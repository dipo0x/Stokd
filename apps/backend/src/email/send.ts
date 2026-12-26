/**
 * Email delivery through Resend. Mirrors push: at most one email per (key, user), skipped when the
 * person has no verified email or has unsubscribed, and a complete no-op when RESEND_API_KEY is unset.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

import { and, eq, inArray } from 'drizzle-orm';

import { keyFor, sharedLegacyKey } from '../auth/keys.js';
import { db, schema } from '../db/client.js';
import { env } from '../env.js';
import { withAntiPhishing, type Ctx, type Mail } from './templates.js';

export const emailEnabled = Boolean(env.RESEND_API_KEY);

const b64 = (s: string) => Buffer.from(s).toString('base64url');
const unsubMac = (key: Buffer, userId: string) => createHmac('sha256', key).update(`unsub:${userId}`).digest();

/** A signed, non-expiring token that can only switch one user's email off. */
export function unsubscribeToken(userId: string) {
  return `${b64(userId)}.${unsubMac(keyFor('unsubscribe'), userId).toString('base64url')}`;
}

export function readUnsubscribeToken(token: string): string | null {
  const [id, mac] = token.split('.');
  if (!id || !mac) return null;
  const userId = Buffer.from(id, 'base64url').toString();
  const got = Buffer.from(mac, 'base64url');
  // Links already sent never expire and were signed with JWT_SECRET itself: they keep working. All one can do is
  // switch that person's email off.
  return [keyFor('unsubscribe'), sharedLegacyKey()].some((key) => {
    const want = unsubMac(key, userId);
    return got.length === want.length && timingSafeEqual(got, want);
  })
    ? userId
    : null;
}

export const unsubscribeUrl = (userId: string) =>
  `${env.API_PUBLIC_URL}/v1/email/unsubscribe?t=${unsubscribeToken(userId)}`;

type Recipient = { id: string; email: string | null; handle: string | null; emailOptIn: boolean };

/**
 * The anti-phishing code of the account that uses `to`, if it set one. Every email goes out with it (sign-in codes
 * included), so a lookup failure stops the send rather than sending one without it.
 */
async function antiPhishingCodeOf(to: string): Promise<string | null> {
  const u = await db.query.users.findFirst({ where: eq(schema.users.email, to.trim().toLowerCase()), columns: { antiPhishingCode: true } });
  return u?.antiPhishingCode ?? null;
}

async function post(
  to: string,
  plainMail: Mail,
  unsub: string,
  idempotencyKey: string,
  attachments?: { filename: string; content: string }[],
) {
  const mail = withAntiPhishing(plainMail, await antiPhishingCodeOf(to));
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${env.RESEND_API_KEY}`,
      'content-type': 'application/json',
      'idempotency-key': idempotencyKey,
    },
    body: JSON.stringify({
      from: env.EMAIL_FROM,
      to: [to],
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      ...(attachments ? { attachments } : {}),
      headers: { 'List-Unsubscribe': `<${unsub}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${await res.text()}`);
}

/**
 * Sends `build(ctx, user)` to each user, once per `key`. A failure sends nothing and releases the key so
 * the next attempt can retry. Returns how many emails went out.
 */
export async function emailUsers(key: string, userIds: string[], build: (ctx: Ctx, user: Recipient) => Mail): Promise<number> {
  if (!emailEnabled || userIds.length === 0) return 0;
  const users = await db.query.users.findMany({
    columns: { id: true, email: true, handle: true, emailOptIn: true },
    where: inArray(schema.users.id, userIds),
  });
  let sent = 0;
  for (const u of users) {
    if (!u.email || !u.emailOptIn) continue;
    const dedupe = `email:${key}`;
    const fresh = await db.insert(schema.notificationsSent).values({ key: dedupe, userId: u.id }).onConflictDoNothing().returning();
    if (fresh.length === 0) continue;
    try {
      const unsub = unsubscribeUrl(u.id);
      await post(u.email, build({ handle: u.handle, unsubscribeUrl: unsub }, u), unsub, `${dedupe}:${u.id}`);
      sent++;
    } catch (err) {
      await db
        .delete(schema.notificationsSent)
        .where(and(eq(schema.notificationsSent.key, dedupe), eq(schema.notificationsSent.userId, u.id)));
      throw err;
    }
  }
  return sent;
}

/** A statement the person asked for: sent even if they unsubscribed from other mail, with the CSV attached. */
export async function emailStatement(to: string, mail: Mail, csv: { filename: string; content: string }, key: string) {
  if (!emailEnabled) throw new Error('RESEND_API_KEY is not set');
  await post(to, mail, env.APP_URL, key, [{ filename: csv.filename, content: Buffer.from(csv.content, 'utf8').toString('base64') }]);
}

/**
 * A transactional message to one address, sent whatever the person's newsletter choice (it is about their
 * own account). `idempotencyKey` makes Resend drop a repeat of the same send for 24 h.
 */
export async function emailOnce(to: string, mail: Mail, idempotencyKey: string) {
  if (!emailEnabled) throw new Error('RESEND_API_KEY is not set');
  await post(to, mail, env.APP_URL, idempotencyKey);
}

/** One-off message to an address that is not necessarily a user (used by the test script). */
export async function emailAddress(to: string, mail: Mail) {
  if (!emailEnabled) throw new Error('RESEND_API_KEY is not set');
  await post(to, mail, `${env.APP_URL}`, `test:${Date.now()}:${to}`);
}
