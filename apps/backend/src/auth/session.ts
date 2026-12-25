import { eq } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { jwtVerify, SignJWT } from 'jose';
import type { Address } from 'viem';

import { drop, fresh } from '../cache.js';
import { db, schema } from '../db/client.js';
import { env } from '../env.js';
import { ACCESS_COOKIE, readCookie } from './cookies.js';
import { csrfOk } from './csrf.js';
import { familyLive, revokeAllFamilies } from './refreshTokens.js';

const secret = new TextEncoder().encode(env.JWT_SECRET);
const ISSUER = 'stokd';
const TTL = '30d';
const ADDRESS = /^0x[0-9a-f]{40}$/;

/** How long a session cutoff is cached per address. A revoke drops the entry, so this only bounds races. */
const CUTOFF_TTL_S = 60;
const cutoffKey = (address: string) => `session-cutoff:${address}`;

/** Access tokens: 15 minutes, renewed through /auth/refresh with a refresh token (auth/refreshTokens.ts). */
export const ACCESS_TTL_SECONDS = 15 * 60;

/** A 15-minute access token for one sign-in (refresh-token family `familyId`). */
export async function issueAccessToken(address: Address | string, familyId: string): Promise<string> {
  return new SignJWT({ typ: 'access', sid: familyId })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(address.toLowerCase())
    .setIssuer(ISSUER)
    .setIssuedAt()
    .setExpirationTime(`${ACCESS_TTL_SECONDS}s`)
    .sign(secret);
}

/** The old 30-day session token, for clients that predate refresh tokens (LEGACY_SESSIONS). */
export async function issueSession(address: Address): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(address.toLowerCase())
    .setIssuer(ISSUER)
    .setIssuedAt()
    .setExpirationTime(TTL)
    .sign(secret);
}

/**
 * The session cutoff for this wallet as epoch ms, or null (no cutoff). It is the later of
 * `users.sessions_valid_after` (sign out everywhere) and `revoked_wallets.revoked_at` (the account was
 * erased, so its users row and the cutoff on it are gone). Cached for a minute; a cache failure falls
 * through to the database, and a database failure is thrown (the request fails closed rather than
 * skipping the check).
 */
async function sessionCutoff(address: string): Promise<number | null> {
  return fresh(cutoffKey(address), CUTOFF_TTL_S, () => readCutoff(address));
}

/** The cutoff straight from the database, no cache (refresh rotation reads it too). */
export async function readCutoff(address: string): Promise<number | null> {
  const [user, erased] = await Promise.all([
    db.query.users.findFirst({
      columns: { sessionsValidAfter: true },
      where: eq(schema.users.address, address),
    }),
    db.query.revokedWallets.findFirst({
      columns: { revokedAt: true },
      where: eq(schema.revokedWallets.address, address),
    }),
  ]);
  const times = [user?.sessionsValidAfter?.getTime(), erased?.revokedAt.getTime()].filter((t): t is number => typeof t === 'number');
  return times.length ? Math.max(...times) : null;
}

/** Whether a session issued at `iatSeconds` has been signed out since, read from the database (never the cache). */
export async function revokedSince(address: string, iatSeconds: number): Promise<boolean> {
  const cutoff = await readCutoff(address.toLowerCase());
  return cutoff !== null && iatSeconds * 1000 < cutoff;
}

/** Clears the cached cutoff, so the next request reads the database. Call after the cutoff changes. */
export async function dropSessionCutoff(address: string): Promise<void> {
  await drop(cutoffKey(address.toLowerCase()));
}

/**
 * Ends every session of this wallet issued until now (sign out everywhere, account deletion): every
 * refresh-token family is revoked, which also stops their access tokens. A wallet with no users row has
 * nothing to store the cutoff in, so its old 30-day tokens stay valid until they expire.
 * Returns whether a cutoff was stored.
 */
export async function revokeSessions(address: string): Promise<boolean> {
  await revokeAllFamilies(address);
  const rows = await db
    .update(schema.users)
    .set({ sessionsValidAfter: new Date() })
    .where(eq(schema.users.address, address.toLowerCase()))
    .returning({ id: schema.users.id });
  // After the write, so a reader racing the update can't re-cache the old cutoff past this point
  // (beyond the ~60s TTL in the worst case).
  await dropSessionCutoff(address);
  return rows.length > 0;
}

declare module 'fastify' {
  interface FastifyRequest {
    /** Lowercased wallet address of the signed-in user. Set by `requireAuth`. */
    address: Address;
    /** When the session token was issued (its `iat`, in seconds). Set by `requireAuth`. */
    sessionIssuedAt: number;
    /** The refresh-token family of this sign-in, or null for an old 30-day token. Set by `requireAuth`. */
    sessionFamily: string | null;
  }
}

type SessionCheck =
  | { ok: true; address: Address; iat: number; family: string | null }
  | { ok: false; status: 401 | 403; error: string; message: string };

/**
 * Whether the request carries a valid, unrevoked session, and whose. The Expo app (and older builds) send a
 * Bearer header; the website sends the HttpOnly `stokd_at` cookie, and a cookie-authenticated write must also
 * pass the CSRF check (auth/csrf.ts). A Bearer header wins when both are present.
 */
async function checkSession(req: FastifyRequest): Promise<SessionCheck> {
  const header = req.headers.authorization;
  const fromCookie = header?.startsWith('Bearer ') ? undefined : readCookie(req, ACCESS_COOKIE);
  const jwt = header?.startsWith('Bearer ') ? header.slice(7) : fromCookie;
  if (!jwt) return { ok: false, status: 401, error: 'unauthorized', message: 'Missing session' };
  if (fromCookie && !csrfOk(req)) return { ok: false, status: 403, error: 'csrf', message: 'This request did not come from the Stokd website' };
  let sub: string;
  let iat: number;
  let family: string | null = null;
  try {
    const { payload } = await jwtVerify(jwt, secret, { issuer: ISSUER, algorithms: ['HS256'], requiredClaims: ['sub', 'exp', 'iat'] });
    // Session tokens carry a wallet and nothing else; agent (MCP) tokens have another issuer and a `cid`.
    if (!payload.sub || !ADDRESS.test(payload.sub) || 'cid' in payload || typeof payload.iat !== 'number') throw new Error('not a session token');
    if (payload.typ === 'access') {
      if (typeof payload.sid !== 'string' || !payload.sid) throw new Error('access token without a family');
      family = payload.sid;
    } else if (payload.typ !== undefined || !env.LEGACY_SESSIONS || fromCookie) {
      // Cookies only ever hold access tokens; an old 30-day token is a Bearer header or nothing.
      throw new Error('not a session token');
    }
    sub = payload.sub;
    iat = payload.iat;
  } catch {
    return { ok: false, status: 401, error: 'unauthorized', message: 'Invalid or expired token' };
  }
  const revoked = { ok: false, status: 401, error: 'session_revoked', message: 'This session was signed out. Sign in again.' } as const;
  // Signing out one device revokes its family: its access tokens stop here, not 15 minutes later.
  if (family && !(await familyLive(family))) return revoked;
  // Outside the try above: a database error here must surface as a server error, not pass as valid
  // and not read as "signed out" either.
  const cutoff = await sessionCutoff(sub);
  // iat is whole seconds, so a token issued in the same second as the cutoff counts as before it.
  if (cutoff !== null && iat * 1000 < cutoff) return revoked;
  return { ok: true, address: sub as Address, iat, family };
}

/** preHandler: reject the request unless it carries a valid, unrevoked session (checkSession). */
export async function requireAuth(req: FastifyRequest, reply: FastifyReply) {
  const s = await checkSession(req);
  if (!s.ok) return reply.code(s.status).send({ error: s.error, message: s.message });
  req.address = s.address;
  req.sessionIssuedAt = s.iat;
  req.sessionFamily = s.family;
}

/** Who is signed in on a public route, or null for anyone else (no session, or one that is no longer good). */
export async function viewerAddress(req: FastifyRequest): Promise<Address | null> {
  const s = await checkSession(req);
  return s.ok ? s.address : null;
}
