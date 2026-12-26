/**
 * Account erasure: the signed link emailed by POST /v1/me/delete-request, and the erasure it confirms.
 * The erasure is the runbook in DATABASE.md ("Account deletion and GDPR"), run in one transaction.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';

import { keyFor } from '../auth/keys.js';
import { dropSessionCutoff } from '../auth/session.js';
import { db, schema } from '../db/client.js';
import { sendAccountDeletedEmail } from '../email/deletedMail.js';
import { env } from '../env.js';

/** How long a confirmation link works. */
export const DELETE_LINK_TTL_S = 24 * 60 * 60;

const uuid = z.string().uuid();

type Bound = { id: string; address: string; email: string | null };

/**
 * The MAC binds the link to the user id, the wallet, the email it was sent to and the expiry. It is
 * single use because a confirmed erasure deletes the users row it names (a new account gets a new id),
 * and it stops working early if the email on the account changes.
 */
const mac = (u: Bound, exp: number) =>
  createHmac('sha256', keyFor('account-delete')).update(`acct-delete:v1:${u.id}:${exp}:${u.address}:${u.email ?? ''}`).digest();

export function deleteToken(u: Bound, now = Date.now()): string {
  const exp = Math.floor(now / 1000) + DELETE_LINK_TTL_S;
  return `${Buffer.from(u.id).toString('base64url')}.${exp}.${mac(u, exp).toString('base64url')}`;
}

export const deleteConfirmUrl = (u: Bound) => `${env.API_PUBLIC_URL}/v1/account/delete?t=${deleteToken(u)}`;

/** The parts of a well-formed, unexpired token. Says nothing about the MAC yet. */
function parseToken(token: string): { userId: string; exp: number; mac: Buffer } | null {
  if (token.length > 300) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [id, expRaw, macRaw] = parts as [string, string, string];
  const userId = Buffer.from(id, 'base64url').toString();
  if (!uuid.safeParse(userId).success || !/^\d{1,12}$/.test(expRaw)) return null;
  const exp = Number(expRaw);
  if (exp * 1000 <= Date.now()) return null;
  return { userId, exp, mac: Buffer.from(macRaw, 'base64url') };
}

function macMatches(u: Bound, exp: number, got: Buffer) {
  const want = mac(u, exp);
  return got.length === want.length && timingSafeEqual(got, want);
}

/** The account a valid, unused, unexpired link would erase, for the confirm page. Reads only. */
export async function checkDeleteToken(token: string): Promise<{ handle: string | null } | null> {
  const t = parseToken(token);
  if (!t) return null;
  const u = await db.query.users.findFirst({
    where: eq(schema.users.id, t.userId),
    columns: { id: true, address: true, email: true, handle: true },
  });
  if (!u || !macMatches(u, t.exp, t.mac)) return null;
  return { handle: u.handle };
}

/**
 * Erases the account a valid link names, in one transaction: sessions revoked first (and the cutoff
 * kept in `revoked_wallets`, which outlives the users row), then everything keyed by wallet or email,
 * the person's chat messages turned into removed system notes, and last the users row, which cascades
 * push_tokens, push_outbox, price_alerts, nearby_presence, portfolio_snapshots and notifications_sent.
 * Chain-indexed tables (squads, seats, boosts, allowances) mirror the public chain and stay.
 * Returns the erased user id, or null when the link is invalid, expired or already used.
 */
export async function eraseWithToken(token: string): Promise<{ userId: string } | null> {
  const t = parseToken(token);
  if (!t) return null;

  const erased = await db.transaction(async (tx) => {
    // Locked, so two confirmations at once erase once and the second sees no row.
    const [u] = await tx
      .select({ id: schema.users.id, address: schema.users.address, email: schema.users.email })
      .from(schema.users)
      .where(eq(schema.users.id, t.userId))
      .for('update');
    if (!u || !macMatches(u, t.exp, t.mac)) return null;
    const address = u.address;

    // Sessions first. now() is the transaction's start time, the same instant in both writes.
    await tx.update(schema.users).set({ sessionsValidAfter: sql`now()` }).where(eq(schema.users.id, u.id));
    await tx
      .insert(schema.revokedWallets)
      .values({ address, revokedAt: sql`now()` })
      .onConflictDoUpdate({ target: schema.revokedWallets.address, set: { revokedAt: sql`now()` } });

    // Keyed by wallet or email, so not cascaded from users.
    // Passkeys are keyed by address, not the user row, so they'd outlive the account (and keep signing in).
    await tx.delete(schema.passkeys).where(eq(schema.passkeys.address, address));
    await tx.delete(schema.passkeyChallenges).where(eq(schema.passkeyChallenges.address, address));
    // Refresh tokens too: with their rows gone no family is live, so the access tokens stop as well.
    await tx.delete(schema.refreshTokens).where(eq(schema.refreshTokens.address, address));
    // The account activity log goes with the account (it names devices and countries).
    await tx.delete(schema.securityEvents).where(eq(schema.securityEvents.address, address));
    await tx.delete(schema.agentConnections).where(eq(schema.agentConnections.address, address));
    await tx.delete(schema.agentLimits).where(eq(schema.agentLimits.address, address));
    await tx.delete(schema.oauthCodes).where(eq(schema.oauthCodes.address, address));
    if (u.email) await tx.delete(schema.emailCodes).where(eq(schema.emailCodes.email, u.email));
    // squad_messages_author_kind requires author and kind to change together.
    await tx
      .update(schema.squadMessages)
      .set({ author: null, kind: 'system', body: 'Message removed' })
      .where(eq(schema.squadMessages.author, address));

    await tx.delete(schema.users).where(eq(schema.users.id, u.id));
    return { userId: u.id, address, email: u.email };
  });
  if (!erased) return null;

  // After the commit, so a request racing the transaction can't re-cache the old cutoff past this point.
  await dropSessionCutoff(erased.address);
  // Confirmation to the address the account had. Never throws and never logs the address.
  void sendAccountDeletedEmail(erased.email);
  return { userId: erased.userId };
}
