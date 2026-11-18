import { and, asc, desc, eq, ilike, ne, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { erc20Abi, type Address } from 'viem';
import { z } from 'zod';

import { requireAuth } from '../auth/session.js';
import { publicClient } from '../chain/client.js';
import { marketClient } from '../chain/market.js';
import { readNav } from '../chain/nav.js';
import { BASE_USDC } from '../market/dex.js';
import { forget, shared } from '../cache.js';
import { db, schema } from '../db/client.js';
import { env } from '../env.js';
import { readEmailProof } from './emailAuth.js';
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
  /** From POST /v1/auth/email/verify. Required the first time, while the account has no email. */
  emailProof: z.string().max(600).optional(),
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

/** Handles and avatars show up in squad member lists and recommendations; drop those after a profile change. */
const forgetPeople = () => forget('squads:one:', 'users:recommended:');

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

  // People worth following when the search box is empty: the biggest investors first, by what they
  // have actually bought through filled squads, then the most active, then the newest. Never empty
  // while anyone has finished onboarding.
  app.get('/v1/users/recommended', async (req) => {
    const { limit } = parse(z.object({ limit: limitParam }), req.query);
    return shared(`users:recommended:${limit}`, 60, async () => {
      const filled = and(eq(schema.squads.chainId, schema.seats.chainId), eq(schema.squads.squadId, schema.seats.squadId), eq(schema.squads.status, 'filled'));
      const invested = sql<string>`coalesce(sum(${schema.seats.amount}) filter (where ${schema.squads.squadId} is not null and not ${schema.seats.refunded}), 0)`;
      const rows = await db
        .select({
          user: schema.users,
          seatCount: sql<number>`count(${schema.seats.squadId})::int`,
          invested: sql<string>`${invested}::text`,
          held: sql<number>`count(distinct ${schema.squads.stock}) filter (where not ${schema.seats.refunded})::int`,
        })
        .from(schema.users)
        .leftJoin(schema.seats, eq(schema.seats.member, schema.users.address))
        .leftJoin(schema.squads, filled)
        .where(sql`${schema.users.handle} is not null`)
        .groupBy(schema.users.id)
        .orderBy(desc(invested), desc(sql`count(${schema.seats.squadId})`), desc(schema.users.createdAt))
        .limit(limit);
      return {
        users: rows.map((r) => ({ ...toPublicUser(r.user), squads: r.seatCount, invested: r.invested, stocks: r.held })),
      };
    });
  });

  // What someone holds: their filled-squad seats grouped by stock. Public, like the squad member list.
  app.get('/v1/users/:handle/portfolio', async (req) => {
    const { handle } = parse(z.object({ handle: handleParam }), req.params);
    const user = await db.query.users.findFirst({ where: eq(schema.users.handle, handle) });
    if (!user) throw new HttpError(404, 'not_found', 'No user with that handle');

    const held = await db
      .select({
        stock: schema.squads.stock,
        symbol: schema.stocks.symbol,
        name: schema.stocks.name,
        decimals: schema.stocks.decimals,
        priceFeed: schema.stocks.priceFeed,
        shares: sql<string>`coalesce(sum(${schema.seats.shares}), 0)::text`,
        invested: sql<string>`coalesce(sum(${schema.seats.amount}), 0)::text`,
        squads: sql<number>`count(*)::int`,
      })
      .from(schema.seats)
      .innerJoin(
        schema.squads,
        and(eq(schema.squads.chainId, schema.seats.chainId), eq(schema.squads.squadId, schema.seats.squadId)),
      )
      .leftJoin(
        schema.stocks,
        and(eq(schema.stocks.chainId, schema.squads.chainId), eq(schema.stocks.address, schema.squads.stock)),
      )
      .where(
        and(
          eq(schema.seats.chainId, env.SQUAD_CHAIN_ID),
          eq(schema.seats.member, user.address),
          eq(schema.seats.refunded, false),
          eq(schema.squads.status, 'filled'),
        ),
      )
      .groupBy(
        schema.squads.stock,
        schema.stocks.symbol,
        schema.stocks.name,
        schema.stocks.decimals,
        schema.stocks.priceFeed,
      );

    const [open] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.seats)
      .innerJoin(
        schema.squads,
        and(eq(schema.squads.chainId, schema.seats.chainId), eq(schema.squads.squadId, schema.seats.squadId)),
      )
      .where(
        and(
          eq(schema.seats.chainId, env.SQUAD_CHAIN_ID),
          eq(schema.seats.member, user.address),
          eq(schema.squads.status, 'open'),
        ),
      );

    // Gain and loss need a price for every holding; with a gap the total would be wrong, so say nothing.
    const priced = await Promise.all(
      held.map(async (h) => {
        const nav = h.priceFeed ? await readNav(h.priceFeed as Address) : null;
        const units = h.decimals === null ? 0 : Number(BigInt(h.shares)) / 10 ** h.decimals;
        return { nav, units };
      }),
    );
    const invested = held.reduce((sum, h) => sum + BigInt(h.invested), 0n);
    let performance: {
      value: string;
      pnl: string;
      pnlPct: number | null;
      dayChange: string | null;
      dayChangePct: number | null;
    } | null = null;
    if (held.length > 0 && priced.every((p) => p.nav)) {
      const value = priced.reduce((sum, p) => sum + p.units * p.nav!.value, 0);
      const valueUnits = BigInt(Math.round(value * 1e6));
      const dayAgoKnown = priced.every((p) => p.nav!.dayAgo !== null);
      const dayAgoValue = dayAgoKnown ? priced.reduce((sum, p) => sum + p.units * p.nav!.dayAgo!, 0) : null;
      performance = {
        value: valueUnits.toString(),
        pnl: (valueUnits - invested).toString(),
        pnlPct: invested > 0n ? (Number(valueUnits - invested) / Number(invested)) * 100 : null,
        dayChange: dayAgoValue === null ? null : BigInt(Math.round((value - dayAgoValue) * 1e6)).toString(),
        dayChangePct: dayAgoValue && dayAgoValue > 0 ? ((value - dayAgoValue) / dayAgoValue) * 100 : null,
      };
    }

    return {
      user: { ...toPublicUser(user), country: user.country, joinedAt: user.createdAt },
      holdings: held.map(({ priceFeed: _feed, ...h }) => h),
      invested: invested.toString(),
      openSeats: open?.n ?? 0,
      performance,
    };
  });

  app.register(async (authed) => {
    authed.addHook('preHandler', requireAuth);

    authed.get('/v1/me', async (req) => ({ user: toUser(await currentUser(req.address)) }));

    // Cash balance for the Home screen: the signed-in wallet's USDC on Base mainnet (where the tokenized
    // stocks trade and where deposits arrive), in 6-decimal base units. Read live from the chain, so a
    // deposit made straight to the Base Account address shows up here without Stokd doing anything.
    authed.get('/v1/me/balance', async (req) => {
      const usdc = await marketClient.readContract({
        address: BASE_USDC,
        abi: erc20Abi,
        functionName: 'balanceOf',
        args: [req.address as Address],
      });
      return { usdc: usdc.toString(), configured: true };
    });

    // Accounts are never deleted from the app. "Delete account" only emails a request (see account.ts).

    // Create or update the signed-in user's profile.
    authed.put('/v1/me', async (req, reply) => {
      const { emailProof, ...body } = parse(profileBody, req.body);
      if (BLOCKED_COUNTRIES.has(body.country)) {
        throw new HttpError(403, 'region_unavailable', 'Tokenized stocks are not available in your region');
      }
      if (await handleTaken(body.handle, req.address)) {
        throw new HttpError(409, 'handle_taken', 'That handle is taken');
      }

      // Email is required, and it is only ever one Stokd emailed a code to. Typed-in addresses are not trusted.
      const current = await db.query.users.findFirst({ where: eq(schema.users.address, req.address), columns: { email: true } });
      let email = current?.email ?? null;
      if (!email) {
        email = emailProof ? readEmailProof(emailProof) : null;
        if (!email) throw new HttpError(422, 'email_required', 'Confirm your email to continue');
        // One account per email: a known email signs in to its own wallet, it never starts a second account.
        const owner = await db.query.users.findFirst({ where: eq(schema.users.email, email), columns: { address: true } });
        if (owner && owner.address !== req.address) {
          throw new HttpError(409, 'email_taken', 'That email already has a Stokd account. Use Continue with email to sign in to it.');
        }
      }

      try {
        const [user] = await db
          .insert(schema.users)
          .values({ address: req.address, ...body, email })
          .onConflictDoUpdate({
            target: schema.users.address,
            set: { ...body, email, updatedAt: new Date() },
          })
          .returning();
        await forgetPeople();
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
