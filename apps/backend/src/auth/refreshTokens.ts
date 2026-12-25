/**
 * Refresh tokens: 30 days, opaque, random, and stored only as a SHA-256 hash (refresh_tokens).
 *
 * Every sign-in starts a family. Refreshing marks the presented token used and adds its successor to the
 * same family, so each token works exactly once. A used token presented again means two parties hold it
 * (one of them stole it), and nothing tells them apart: the whole family is revoked, which signs out both.
 * Access tokens carry their family's id (`sid`), so revoking a family also ends its access tokens.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';

import { and, eq, gt, isNull, lt } from 'drizzle-orm';

import { drop, fresh } from '../cache.js';
import { db, schema } from '../db/client.js';

const { refreshTokens } = schema;

export const REFRESH_TTL_SECONDS = 30 * 24 * 60 * 60;
/** How long "is this family still live" is cached. Revoking drops the entry, so this only bounds races. */
const LIVE_TTL_S = 60;
const liveKey = (familyId: string) => `session-family:${familyId}`;

export const hashRefreshToken = (token: string) => createHash('sha256').update(token).digest('hex');
const newToken = () => randomBytes(32).toString('base64url');
const expiry = () => new Date(Date.now() + REFRESH_TTL_SECONDS * 1000);

export type Issued = { familyId: string; refreshToken: string; address: string };

/** Starts a new family for this wallet (a sign-in) and returns its first refresh token. */
export async function startFamily(address: string): Promise<Issued> {
  const familyId = randomUUID();
  const refreshToken = newToken();
  const lower = address.toLowerCase();
  await db.insert(refreshTokens).values({ familyId, address: lower, tokenHash: hashRefreshToken(refreshToken), expiresAt: expiry() });
  // Opportunistic sweep, like the SIWE nonces: rows past expiry can never be used again.
  await db.delete(refreshTokens).where(lt(refreshTokens.expiresAt, new Date()));
  return { familyId, refreshToken, address: lower };
}

export type Rotated = ({ ok: true } & Issued) | { ok: false; reason: 'unknown' | 'expired' | 'revoked' | 'reused' };

/**
 * Spends a refresh token and returns its successor. `cutoff` gives the wallet's sign-out-everywhere time
 * (epoch ms) or null: a token from before it is refused and its family revoked.
 */
export async function rotate(presented: string, cutoff: (address: string) => Promise<number | null>): Promise<Rotated> {
  const row = await db.query.refreshTokens.findFirst({ where: eq(refreshTokens.tokenHash, hashRefreshToken(presented)) });
  if (!row) return { ok: false, reason: 'unknown' };
  if (row.revokedAt) return { ok: false, reason: 'revoked' };
  if (row.usedAt) {
    await revokeFamily(row.familyId);
    return { ok: false, reason: 'reused' };
  }
  if (row.expiresAt.getTime() <= Date.now()) return { ok: false, reason: 'expired' };
  const after = await cutoff(row.address);
  if (after !== null && row.createdAt.getTime() < after) {
    await revokeFamily(row.familyId);
    return { ok: false, reason: 'revoked' };
  }

  // Claim it exactly once. Two requests racing with the same token: one wins, the other is a reuse.
  const claimed = await db
    .update(refreshTokens)
    .set({ usedAt: new Date() })
    .where(and(eq(refreshTokens.id, row.id), isNull(refreshTokens.usedAt), isNull(refreshTokens.revokedAt)))
    .returning({ id: refreshTokens.id });
  if (claimed.length === 0) {
    await revokeFamily(row.familyId);
    return { ok: false, reason: 'reused' };
  }

  const refreshToken = newToken();
  await db.insert(refreshTokens).values({ familyId: row.familyId, address: row.address, tokenHash: hashRefreshToken(refreshToken), expiresAt: expiry() });
  return { ok: true, familyId: row.familyId, refreshToken, address: row.address };
}

/** Revokes every token of one family (one signed-in device). */
export async function revokeFamily(familyId: string): Promise<void> {
  await db.update(refreshTokens).set({ revokedAt: new Date() }).where(and(eq(refreshTokens.familyId, familyId), isNull(refreshTokens.revokedAt)));
  await drop(liveKey(familyId));
}

/** The family a refresh token belongs to, whatever its state; null when it was never issued. */
export async function familyOf(presented: string): Promise<string | null> {
  const row = await db.query.refreshTokens.findFirst({
    columns: { familyId: true },
    where: eq(refreshTokens.tokenHash, hashRefreshToken(presented)),
  });
  return row?.familyId ?? null;
}

/** Revokes every family of this wallet (sign out everywhere). Returns how many families were live. */
export async function revokeAllFamilies(address: string): Promise<number> {
  const rows = await db
    .update(refreshTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(refreshTokens.address, address.toLowerCase()), isNull(refreshTokens.revokedAt)))
    .returning({ familyId: refreshTokens.familyId });
  const families = [...new Set(rows.map((r) => r.familyId))];
  await Promise.all(families.map((f) => drop(liveKey(f))));
  return families.length;
}

/** Whether a family can still be used: it has a token that is neither revoked nor expired. */
export async function familyLive(familyId: string): Promise<boolean> {
  return fresh(liveKey(familyId), LIVE_TTL_S, async () => {
    const row = await db.query.refreshTokens.findFirst({
      columns: { id: true },
      where: and(eq(refreshTokens.familyId, familyId), isNull(refreshTokens.revokedAt), gt(refreshTokens.expiresAt, new Date())),
    });
    return !!row;
  });
}
