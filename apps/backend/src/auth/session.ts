import { eq } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { jwtVerify, SignJWT } from 'jose';
import type { Address } from 'viem';

import { drop, fresh } from '../cache.js';
import { db, schema } from '../db/client.js';
import { env } from '../env.js';

const secret = new TextEncoder().encode(env.JWT_SECRET);
const ISSUER = 'stokd';
const TTL = '30d';
const ADDRESS = /^0x[0-9a-f]{40}$/;

/** How long a session cutoff is cached per address. A revoke drops the entry, so this only bounds races. */
const CUTOFF_TTL_S = 60;
const cutoffKey = (address: string) => `session-cutoff:${address}`;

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

/** The cutoff straight from the database, no cache. */
async function readCutoff(address: string): Promise<number | null> {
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
 * Ends every session of this wallet issued until now (sign out everywhere, account deletion). A wallet
 * with no users row has nothing to store the cutoff in; its sessions stay valid until they expire.
 * Returns whether a cutoff was stored.
 */
export async function revokeSessions(address: string): Promise<boolean> {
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
  }
}

/** preHandler: reject the request unless it carries a valid, unrevoked Bearer session. */
export async function requireAuth(req: FastifyRequest, reply: FastifyReply) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    return reply.code(401).send({ error: 'unauthorized', message: 'Missing bearer token' });
  }
  let sub: string;
  let iat: number;
  try {
    const { payload } = await jwtVerify(header.slice(7), secret, { issuer: ISSUER, algorithms: ['HS256'], requiredClaims: ['sub', 'exp', 'iat'] });
    // Session tokens carry a wallet and nothing else; agent (MCP) tokens have another issuer and a `cid`.
    if (!payload.sub || !ADDRESS.test(payload.sub) || 'cid' in payload || typeof payload.iat !== 'number') throw new Error('not a session token');
    sub = payload.sub;
    iat = payload.iat;
  } catch {
    return reply.code(401).send({ error: 'unauthorized', message: 'Invalid or expired token' });
  }
  // Outside the try above: a database error here must surface as a server error, not pass as valid
  // and not read as "signed out" either.
  const cutoff = await sessionCutoff(sub);
  // iat is whole seconds, so a token issued in the same second as the cutoff counts as before it.
  if (cutoff !== null && iat * 1000 < cutoff) {
    return reply.code(401).send({ error: 'session_revoked', message: 'This session was signed out. Sign in again.' });
  }
  req.address = sub as Address;
  req.sessionIssuedAt = iat;
}
