import { and, asc, desc, eq, gt, isNull, like, lt, ne, or, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { erc20Abi, type Address } from 'viem';
import { z } from 'zod';

import { hashPin, MAX_PIN_TRIES, pinMatches, pinNeedsRehash } from '../auth/pin.js';
import { requireAuth, viewerAddress } from '../auth/session.js';
import { publicClient } from '../chain/client.js';
import { marketClient } from '../chain/market.js';
import { readNav } from '../chain/nav.js';
import { BASE_USDC } from '../market/dex.js';
import { drop, forget, shared } from '../cache.js';
import { db, schema } from '../db/client.js';
import { env } from '../env.js';
import { residenceBlocked } from '../geo/eligibility.js';
import { readEmailProof } from './emailAuth.js';
import { watchWallets } from '../market/walletWatch.js';
import { HttpError, handleParam, limitParam, parse } from '../http.js';
import { alertAccount } from '../security/alerts.js';
import { requestMeta } from '../security/device.js';
import { recordSecurityEvent } from '../security/events.js';

/**
 * Tokenized stocks are Reg S: no US persons. A blocked country of residence (geo/eligibility.ts, one list for
 * the whole server) can't make a profile; trading endpoints also check the connection (assertCanTrade).
 */

/** Profile pictures the app ships (mobile: src/features/avatars). Ids are stored, not images. */
const AVATARS = Array.from({ length: 7 }, (_, i) => `pfp-${String(i + 1).padStart(2, '0')}`) as [string, ...string[]];

/** Handles nobody can take. */
const RESERVED = new Set(['stokd', 'admin', 'support', 'help', 'team', 'official', 'base', 'coinbase']);

type UserRow = typeof schema.users.$inferSelect;

export function toUser(u: UserRow) {
  return { id: u.id, address: u.address, handle: u.handle, avatar: u.avatar, country: u.country, createdAt: u.createdAt, portfolioPublic: u.portfolioPublic };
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
  /** "I am not a US person and I'm not acting for one", ticked with this country. See routes/residence.ts. */
  notUsPerson: z.literal(true).optional(),
  /** Which client is saving: the website or the app on iOS / Android. Recorded when the profile is created, not on later edits. */
  source: z.enum(['web', 'ios', 'android']).optional(),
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
  app.get('/v1/handles/:handle', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req) => {
    const raw = (req.params as { handle: string }).handle;
    const result = handleParam.safeParse(raw);
    if (!result.success) return { handle: String(raw).slice(0, 32), valid: false, available: false };
    return { handle: result.data, valid: true, available: !(await handleTaken(result.data)) };
  });

  // Search people by handle prefix (Search / Add people screens).
  app.get('/v1/users', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
    const { q, limit } = parse(z.object({ q: z.string().trim().min(1).max(16), limit: limitParam }), req.query);
    const prefix = q.toLowerCase().replace(/^@/, '').replace(/[^a-z0-9_]/g, '');
    if (!prefix) return { users: [] };
    const rows = await db
      .select()
      .from(schema.users)
      // LIKE's wildcards and its escape character are escaped, so "a_b" means exactly that (the prefix is already
      // [a-z0-9_], so only `_` can occur; the rest is belt and braces). Plain LIKE so the text_pattern_ops index applies.
      .where(like(schema.users.handle, `${prefix.replace(/[\\%_]/g, '\\$&')}%`))
      .orderBy(asc(schema.users.handle))
      .limit(limit);
    return { users: rows.map(toPublicUser) };
  });

  // People worth following when the search box is empty: the biggest investors first, by what they
  // have actually bought through filled squads, then the most active, then the newest. Never empty
  // while anyone has finished onboarding.
  app.get('/v1/users/recommended', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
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
        // Ranked by what they invested, so only people whose portfolio is public.
        .where(and(sql`${schema.users.handle} is not null`, eq(schema.users.portfolioPublic, true)))
        .groupBy(schema.users.id)
        .orderBy(desc(invested), desc(sql`count(${schema.seats.squadId})`), desc(schema.users.createdAt))
        .limit(limit);
      return {
        users: rows.map((r) => ({ ...toPublicUser(r.user), squads: r.seatCount, invested: r.invested, stocks: r.held })),
      };
    });
  });

  // What someone holds: their filled-squad seats grouped by stock. Public, like the squad member list, unless
  // the person made it private: then only they see it, and anyone else gets who they are and nothing about their
  // money. The empty fields keep the shape older app builds expect, so they show an empty portfolio, never a
  // private one.
  app.get('/v1/users/:handle/portfolio', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req) => {
    const { handle } = parse(z.object({ handle: handleParam }), req.params);
    const user = await db.query.users.findFirst({ where: eq(schema.users.handle, handle) });
    if (!user) throw new HttpError(404, 'not_found', 'No user with that handle');
    if (!user.portfolioPublic && (await viewerAddress(req)) !== user.address) {
      return { user: { ...toPublicUser(user), joinedAt: user.createdAt }, private: true, holdings: [], invested: '0', openSeats: 0, performance: null };
    }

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
      // True only for the owner looking at their own private portfolio: "only you can see this".
      private: !user.portfolioPublic,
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
      const { emailProof, notUsPerson, source, ...body } = parse(profileBody, req.body);
      if (residenceBlocked(body.country)) {
        throw new HttpError(403, 'region_unavailable', 'Tokenized stocks are not available in your region');
      }
      if (await handleTaken(body.handle, req.address)) {
        throw new HttpError(409, 'handle_taken', 'That handle is taken');
      }

      // Email is required, and it is only ever one Stokd emailed a code to. Typed-in addresses are not trusted.
      const current = await db.query.users.findFirst({ where: eq(schema.users.address, req.address), columns: { email: true, country: true } });
      // The not-a-US-person confirmation belongs to the country it was given with: a new country clears it
      // unless this request confirms it again. Same country, no confirmation: left as it was.
      const declaration = notUsPerson ? { notUsPersonAt: new Date() } : current?.country !== body.country ? { notUsPersonAt: null } : {};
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
          .values({ address: req.address, ...body, ...declaration, email, signupSource: source ?? null })
          .onConflictDoUpdate({
            target: schema.users.address,
            set: { ...body, ...declaration, email, updatedAt: new Date() },
          })
          .returning();
        await forgetPeople();
        const created = user!.createdAt.getTime() === user!.updatedAt.getTime();
        // A new account: start the live "money moved" webhooks for its wallet (scripts/wallet-webhooks.ts backfills).
        if (created) void watchWallets([req.address]);
        return reply.code(created ? 201 : 200).send({ user: toUser(user!) });
      } catch (err) {
        // Lost a race for the same handle (or, with a unique email index, the same email).
        const pg = err as { code?: string; constraint_name?: string };
        if (pg.code === '23505' && pg.constraint_name === 'users_email_unique') {
          throw new HttpError(409, 'email_taken', 'That email already has a Stokd account. Use Continue with email to sign in to it.');
        }
        if (pg.code === '23505') throw new HttpError(409, 'handle_taken', 'That handle is taken');
        throw err;
      }
    });

    // Registers this device's Expo push token for the signed-in user, and only for them: the owner is
    // always the caller's own row, never one named in the body. A token already held by another user is
    // moved to the caller. An Expo push token is a per-install secret that only the app on that device is
    // handed, so presenting it is the proof of holding the device; the usual case is one phone signing
    // out of one Stokd account and into another, where the old owner must stop getting its pushes.
    // The move is logged (user ids, never the token), and the route is rate limited against guessing.
    authed.post('/v1/me/push-tokens', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
      const body = parse(pushBody, req.body);
      const user = await currentUser(req.address);
      const previous = await db.transaction(async (tx) => {
        const [held] = await tx
          .select({ userId: schema.pushTokens.userId })
          .from(schema.pushTokens)
          .where(eq(schema.pushTokens.token, body.token))
          .for('update');
        await tx
          .insert(schema.pushTokens)
          .values({ token: body.token, platform: body.platform, userId: user.id })
          .onConflictDoUpdate({ target: schema.pushTokens.token, set: { userId: user.id, platform: body.platform } });
        return held?.userId ?? null;
      });
      if (previous && previous !== user.id) {
        req.log.warn({ fromUser: previous, toUser: user.id, platform: body.platform }, 'push token moved to another user');
      }
      return reply.code(204).send();
    });

    // Whether other people can see this person's portfolio (holdings, amounts, performance, ranking). They
    // always see their own.
    authed.put('/v1/me/portfolio-visibility', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
      const { public: portfolioPublic } = parse(z.object({ public: z.boolean() }).strict(), req.body);
      const user = await currentUser(req.address);
      await db.update(schema.users).set({ portfolioPublic, updatedAt: new Date() }).where(eq(schema.users.id, user.id));
      if (portfolioPublic !== user.portfolioPublic) {
        await recordSecurityEvent(req.address, portfolioPublic ? 'portfolio_public' : 'portfolio_private', requestMeta(req));
      }
      // The ranked list is cached for a minute per size (limitParam, 1 to 100): drop every size, so a portfolio
      // made private leaves it now rather than after one more stale answer.
      await Promise.all(Array.from({ length: 100 }, (_, i) => drop(`users:recommended:${i + 1}`)));
      // Each stock's named holders (cached a minute) are refreshed on their next view.
      await forget('stock:holders:');
      return { public: portfolioPublic };
    });

    // The PIN that opens the app, kept with the account so it survives a reinstall or a new phone. The phone
    // proves it's the owner (Face ID, or the current PIN) before it asks to change it; the server can't see that,
    // so a change is as strong as the session. Checking a PIN is counted here: MAX_PIN_TRIES wrong ones lock it
    // until a new one is set.
    /** How often wrong PIN tries can be cleared without the PIN. */
    const PIN_RESET_EVERY_MS = 24 * 60 * 60 * 1000;
    const pinBody = z.object({ pin: z.string().regex(/^\d{4}$/, 'PIN must be 4 digits') }).strict();
    const pinState = (u: { pinHash: string | null; pinTries: number }) => ({ set: !!u.pinHash, left: Math.max(0, MAX_PIN_TRIES - u.pinTries) });

    authed.get('/v1/me/pin', async (req) => pinState(await currentUser(req.address)));

    authed.put('/v1/me/pin', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
      const { pin } = parse(pinBody, req.body);
      const user = await currentUser(req.address);
      const [row] = await db
        .update(schema.users)
        .set({ pinHash: await hashPin(pin), pinTries: 0, updatedAt: new Date() })
        .where(eq(schema.users.id, user.id))
        .returning({ pinHash: schema.users.pinHash, pinTries: schema.users.pinTries });
      // A new PIN only needs the session, so the person hears about every change (push and email) and can act on
      // one they didn't make.
      const meta = requestMeta(req);
      await recordSecurityEvent(req.address, user.pinHash ? 'pin_changed' : 'pin_set', meta);
      if (user.pinHash) alertAccount(req.address, 'pin_changed', meta, `${user.id}:${Date.now()}`);
      return pinState(row!);
    });

    authed.post('/v1/me/pin/verify', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
      const { pin } = parse(pinBody, req.body);
      const user = await currentUser(req.address);
      if (!user.pinHash) throw new HttpError(404, 'no_pin', 'No PIN is set');
      // Take the try before checking, in one conditional update: guesses sent in parallel each need their own
      // slot under MAX_PIN_TRIES, so a burst can't all be checked against the same "0 tries so far".
      const [slot] = await db
        .update(schema.users)
        .set({ pinTries: sql`${schema.users.pinTries} + 1` })
        .where(and(eq(schema.users.id, user.id), lt(schema.users.pinTries, MAX_PIN_TRIES)))
        .returning({ pinTries: schema.users.pinTries, pinHash: schema.users.pinHash });
      if (!slot) throw new HttpError(423, 'pin_locked', 'Too many wrong tries');
      if (slot.pinHash && (await pinMatches(pin, slot.pinHash))) {
        await db.update(schema.users).set({ pinTries: 0 }).where(eq(schema.users.id, user.id));
        // A hash from an older pepper is made again with the current one: only possible now, with the digits.
        // Only over the hash just checked, so a PIN changed meanwhile is never put back.
        if (pinNeedsRehash(slot.pinHash)) {
          await db
            .update(schema.users)
            .set({ pinHash: await hashPin(pin) })
            .where(and(eq(schema.users.id, user.id), eq(schema.users.pinHash, slot.pinHash)));
        }
        return { ok: true, left: MAX_PIN_TRIES };
      }
      return { ok: false, left: Math.max(0, MAX_PIN_TRIES - slot.pinTries) };
    });

    // Face ID (or the phone passcode) proved it's the owner: wrong tries start over. The server can't see Face ID,
    // so this is only as strong as the session: clearing wrong tries is allowed once a day, or a stolen session
    // could clear them after every 5 guesses and work through all 10,000 PINs. With no wrong tries it changes
    // nothing and isn't counted (the phone calls it on every Face ID unlock). Past the daily one, the way back is
    // the right PIN, or a new PIN.
    authed.post('/v1/me/pin/reset-tries', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
      const user = await currentUser(req.address);
      const since = new Date(Date.now() - PIN_RESET_EVERY_MS);
      const [cleared] = await db
        .update(schema.users)
        .set({ pinTries: 0, pinResetAt: new Date() })
        .where(
          and(
            eq(schema.users.id, user.id),
            gt(schema.users.pinTries, 0),
            or(isNull(schema.users.pinResetAt), lt(schema.users.pinResetAt, since)),
          ),
        )
        .returning({ id: schema.users.id });
      if (!cleared) {
        const now = await currentUser(req.address);
        if (now.pinTries > 0) throw new HttpError(429, 'pin_reset_wait', 'Wrong tries were already cleared today. Enter your PIN, or set a new one.');
        return reply.code(204).send();
      }
      const meta = requestMeta(req);
      await recordSecurityEvent(req.address, 'pin_tries_reset', meta);
      alertAccount(req.address, 'pin_tries_reset', meta, `${user.id}:${Date.now()}`);
      return reply.code(204).send();
    });

    // Which kinds of push this person wants (Settings > Squad alerts / Boost alerts). Enforced when a push
    // is sent (push/expo.ts), so a switch turned off on one phone holds on every device. Price alerts the
    // person set one by one are not covered: deleting the alert is how to stop those.
    const pushPrefsBody = z
      .object({ squadAlerts: z.boolean().optional(), boostAlerts: z.boolean().optional() })
      .strict()
      .refine((b) => b.squadAlerts !== undefined || b.boostAlerts !== undefined, 'nothing to change');
    const toPrefs = (u: { pushSquads: boolean; pushBoosts: boolean }) => ({ squadAlerts: u.pushSquads, boostAlerts: u.pushBoosts });

    authed.get('/v1/me/push-prefs', async (req) => toPrefs(await currentUser(req.address)));

    authed.put('/v1/me/push-prefs', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
      const body = parse(pushPrefsBody, req.body);
      const user = await currentUser(req.address);
      const [row] = await db
        .update(schema.users)
        .set({
          ...(body.squadAlerts !== undefined && { pushSquads: body.squadAlerts }),
          ...(body.boostAlerts !== undefined && { pushBoosts: body.boostAlerts }),
          updatedAt: new Date(),
        })
        .where(eq(schema.users.id, user.id))
        .returning({ pushSquads: schema.users.pushSquads, pushBoosts: schema.users.pushBoosts });
      return toPrefs(row!);
    });

    authed.delete('/v1/me/push-tokens/:token', async (req, reply) => {
      const { token } = parse(z.object({ token: z.string().min(1).max(256) }), req.params);
      const user = await currentUser(req.address);
      await db
        .delete(schema.pushTokens)
        .where(and(eq(schema.pushTokens.token, token), eq(schema.pushTokens.userId, user.id)));
      return reply.code(204).send();
    });
  });
}
