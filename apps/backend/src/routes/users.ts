import { and, asc, eq, ilike, ne } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { requireAuth } from '../auth/session.js';
import { db, schema } from '../db/client.js';
import { HttpError, handleParam, limitParam, parse } from '../http.js';

/**
 * B20 tokenized stocks are Reg S: no US persons. This blocks the country the user
 * declares at sign up; an IP-based check belongs in front of this before mainnet.
 */
const BLOCKED_COUNTRIES = new Set(['US', 'PR', 'GU', 'VI', 'AS', 'MP', 'UM']);

/** Profile pictures the app ships (mobile: src/features/avatars). Ids are stored, not images. */
const AVATARS = Array.from({ length: 7 }, (_, i) => `pfp-${String(i + 1).padStart(2, '0')}`) as [string, ...string[]];

/** Handles nobody can take. */
const RESERVED = new Set(['stokd', 'admin', 'support', 'help', 'team', 'official', 'base', 'coinbase']);

type UserRow = typeof schema.users.$inferSelect;

export function toUser(u: UserRow) {
  return { id: u.id, address: u.address, handle: u.handle, avatar: u.avatar, country: u.country, createdAt: u.createdAt };
}

export function toPublicUser(u: Pick<UserRow, 'address' | 'handle' | 'avatar'>) {
  return { address: u.address, handle: u.handle, avatar: u.avatar };
}

const profileBody = z.object({
  handle: handleParam,
  avatar: z.enum(AVATARS),
  country: z
    .string()
    .length(2)
    .transform((v) => v.toUpperCase()),
});

const pushBody = z.object({
  token: z.string().min(1).max(256),
  platform: z.enum(['ios', 'android', 'web']),
});

async function handleTaken(handle: string, exceptAddress?: string) {
  if (RESERVED.has(handle)) return true;
  const row = await db.query.users.findFirst({
    columns: { id: true },
    where: exceptAddress
      ? and(eq(schema.users.handle, handle), ne(schema.users.address, exceptAddress))
      : eq(schema.users.handle, handle),
  });
  return Boolean(row);
}

async function currentUser(address: string) {
  const user = await db.query.users.findFirst({ where: eq(schema.users.address, address) });
  if (!user) throw new HttpError(404, 'no_profile', 'Create a profile first');
  return user;
}

export async function userRoutes(app: FastifyInstance) {
  // Live "Available" check on the profile screen.
  app.get('/v1/handles/:handle', async (req) => {
    const raw = (req.params as { handle: string }).handle;
    const result = handleParam.safeParse(raw);
    if (!result.success) return { handle: raw, valid: false, available: false };
    return { handle: result.data, valid: true, available: !(await handleTaken(result.data)) };
  });

  // Search people by handle prefix (Search / Add people screens).
  app.get('/v1/users', async (req) => {
    const { q, limit } = parse(z.object({ q: z.string().trim().min(1).max(16), limit: limitParam }), req.query);
    const prefix = q.toLowerCase().replace(/^@/, '').replace(/[^a-z0-9_]/g, '');
    if (!prefix) return { users: [] };
    const rows = await db
      .select()
      .from(schema.users)
      .where(ilike(schema.users.handle, `${prefix}%`))
      .orderBy(asc(schema.users.handle))
      .limit(limit);
    return { users: rows.map(toPublicUser) };
  });

  app.get('/v1/users/:handle', async (req) => {
    const { handle } = parse(z.object({ handle: handleParam }), req.params);
    const user = await db.query.users.findFirst({ where: eq(schema.users.handle, handle) });
    if (!user) throw new HttpError(404, 'not_found', 'No user with that handle');
    return { user: toPublicUser(user) };
  });

  app.register(async (authed) => {
    authed.addHook('preHandler', requireAuth);

    authed.get('/v1/me', async (req) => ({ user: toUser(await currentUser(req.address)) }));

    // Create or update the signed-in user's profile.
    authed.put('/v1/me', async (req, reply) => {
      const body = parse(profileBody, req.body);
      if (BLOCKED_COUNTRIES.has(body.country)) {
        throw new HttpError(403, 'region_unavailable', 'Tokenized stocks are not available in your region');
      }
      if (await handleTaken(body.handle, req.address)) {
        throw new HttpError(409, 'handle_taken', 'That handle is taken');
      }

      try {
        const [user] = await db
          .insert(schema.users)
          .values({ address: req.address, ...body })
          .onConflictDoUpdate({
            target: schema.users.address,
            set: { ...body, updatedAt: new Date() },
          })
          .returning();
        const created = user!.createdAt.getTime() === user!.updatedAt.getTime();
        return reply.code(created ? 201 : 200).send({ user: toUser(user!) });
      } catch (err) {
        // Lost a race for the same handle.
        if ((err as { code?: string }).code === '23505') throw new HttpError(409, 'handle_taken', 'That handle is taken');
        throw err;
      }
    });

    authed.post('/v1/me/push-tokens', async (req, reply) => {
      const body = parse(pushBody, req.body);
      const user = await currentUser(req.address);
      await db
        .insert(schema.pushTokens)
        .values({ token: body.token, platform: body.platform, userId: user.id })
        .onConflictDoUpdate({ target: schema.pushTokens.token, set: { userId: user.id, platform: body.platform } });
      return reply.code(204).send();
    });

    authed.delete('/v1/me/push-tokens/:token', async (req, reply) => {
      const { token } = req.params as { token: string };
      const user = await currentUser(req.address);
      await db
        .delete(schema.pushTokens)
        .where(and(eq(schema.pushTokens.token, token), eq(schema.pushTokens.userId, user.id)));
      return reply.code(204).send();
    });
  });
}
