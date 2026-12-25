import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';

import { and, eq, gt, lt, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { db, schema } from '../db/client.js';
import { keyFor } from '../auth/keys.js';
import { emailAddress, emailEnabled } from '../email/send.js';
import { codeMail } from '../email/codeMail.js';
import { checkEmail } from '../email/validate.js';
import { HttpError, keyedLimit, parse } from '../http.js';

const CODE_TTL_MS = 10 * 60 * 1000;
// The app makes people wait 60 seconds; a few seconds of slack covers the trip to the server.
const RESEND_GAP_MS = 55 * 1000;
export const MAX_ATTEMPTS = 5;
const PROOF_TTL_MS = 30 * 60 * 1000;

/** What is stored for a code: an HMAC bound to the email, never the code itself. */
export const codeHash = (email: string, code: string) => createHmac('sha256', keyFor('email-code')).update(`code:${email}:${code}`).digest('hex');
const hash = codeHash;

/** A fresh six-digit code, leading zeros kept. */
export const newCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0');

/**
 * Why a code was refused, from what the conditional attempt bump found: no row left to bump means the code
 * is gone (expired and swept, or already used) or its tries are spent; a bumped row past its expiry is
 * expired; otherwise the guess was simply wrong.
 */
export function wrongCodeOutcome(
  bumped: { attempts: number; expiresAt: Date } | undefined,
  rowExists: boolean,
  now = Date.now(),
): 'code_expired' | 'too_many_tries' | 'wrong_code' {
  if (!bumped) return rowExists ? 'too_many_tries' : 'code_expired';
  if (bumped.expiresAt.getTime() < now) return 'code_expired';
  return 'wrong_code';
}

/** A short-lived token saying "this person proved they own this email". Spent when the profile is created. */
export function emailProof(email: string) {
  const exp = Date.now() + PROOF_TTL_MS;
  const body = Buffer.from(`${email}|${exp}`).toString('base64url');
  const mac = createHmac('sha256', keyFor('email-proof')).update(`proof:${body}`).digest('base64url');
  return `${body}.${mac}`;
}

export function readEmailProof(token: string): string | null {
  const [body, mac] = token.split('.');
  if (!body || !mac) return null;
  const want = createHmac('sha256', keyFor('email-proof')).update(`proof:${body}`).digest('base64url');
  const a = Buffer.from(mac);
  const b = Buffer.from(want);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const [email, exp] = Buffer.from(body, 'base64url').toString().split('|');
  if (!email || !exp || Number(exp) < Date.now()) return null;
  return email;
}

/** Sign-up and sign-in email codes, sent and checked by Stokd itself. */
export async function emailAuthRoutes(app: FastifyInstance) {
  // Per email, on top of the per-IP limits: a new code resets that code's 5 tries, so without a cap on codes
  // and on wrong guesses per email, an attacker on many IPs could keep guessing at one inbox.
  const sendsPerEmail = keyedLimit(app, 'email-send', { max: 6, timeWindow: '1 hour' }, 'Too many codes for this email. Try again in an hour.');
  const failsPerEmail = keyedLimit(app, 'email-fail', { max: 10, timeWindow: '1 hour' });

  app.post('/v1/auth/email/send', { config: { rateLimit: { max: 6, timeWindow: '10 minutes' } } }, async (req) => {
    const { email: raw } = parse(z.object({ email: z.string().max(320) }), req.body);
    if (!emailEnabled) throw new HttpError(503, 'email_off', 'Email isn’t switched on for this build yet');
    const check = await checkEmail(raw);
    if (!check.ok) throw new HttpError(422, 'invalid_email', check.reason);
    const email = check.email.toLowerCase();
    // Locked out after too many wrong codes: a fresh code would just hand over five more guesses.
    if (await failsPerEmail.exceeded(req, email)) {
      throw new HttpError(429, 'too_many_tries', 'Too many wrong codes. Try again in an hour.');
    }

    const existing = await db.query.emailCodes.findFirst({ where: eq(schema.emailCodes.email, email) });
    if (existing && Date.now() - existing.sentAt.getTime() < RESEND_GAP_MS) {
      throw new HttpError(429, 'rate_limited', 'Wait a few seconds before asking for another code.');
    }

    await sendsPerEmail.hit(req, email);

    const code = newCode();
    const row = { codeHash: hash(email, code), attempts: 0, sentAt: new Date(), expiresAt: new Date(Date.now() + CODE_TTL_MS) };
    await db.insert(schema.emailCodes).values({ email, ...row }).onConflictDoUpdate({ target: schema.emailCodes.email, set: row });
    await emailAddress(email, codeMail(code));
    return { sent: true };
  });

  app.post('/v1/auth/email/verify', { config: { rateLimit: { max: 20, timeWindow: '10 minutes' } } }, async (req) => {
    const body = parse(z.object({ email: z.string().max(320), code: z.string().regex(/^\d{6}$/) }), req.body);
    const email = body.email.trim().toLowerCase();
    if (await failsPerEmail.exceeded(req, email)) {
      throw new HttpError(429, 'too_many_tries', 'Too many wrong codes. Try again in an hour.');
    }
    // Atomic, single use: the right code removes the row in the same statement that checks it, so it works
    // once; a wrong one bumps the count in one conditional update, so parallel guesses can't share a read.
    const used = await db
      .delete(schema.emailCodes)
      .where(
        and(
          eq(schema.emailCodes.email, email),
          eq(schema.emailCodes.codeHash, hash(email, body.code)),
          gt(schema.emailCodes.expiresAt, new Date()),
          lt(schema.emailCodes.attempts, MAX_ATTEMPTS),
        ),
      )
      .returning({ email: schema.emailCodes.email });
    if (used.length === 0) {
      const [bumped] = await db
        .update(schema.emailCodes)
        .set({ attempts: sql`${schema.emailCodes.attempts} + 1` })
        .where(and(eq(schema.emailCodes.email, email), lt(schema.emailCodes.attempts, MAX_ATTEMPTS)))
        .returning({ attempts: schema.emailCodes.attempts, expiresAt: schema.emailCodes.expiresAt });
      const exists = bumped
        ? true
        : Boolean(await db.query.emailCodes.findFirst({ where: eq(schema.emailCodes.email, email), columns: { email: true } }));
      const outcome = wrongCodeOutcome(bumped, exists);
      if (outcome === 'code_expired') throw new HttpError(401, 'code_expired', 'That code has expired. Ask for a new one.');
      if (outcome === 'too_many_tries') {
        await db.delete(schema.emailCodes).where(eq(schema.emailCodes.email, email));
        throw new HttpError(429, 'too_many_tries', 'Too many wrong codes. Ask for a new one.');
      }
      await failsPerEmail.hit(req, email).catch(() => {});
      throw new HttpError(401, 'wrong_code', 'That code isn’t right.');
    }
    const account = await db.query.users.findFirst({ where: eq(schema.users.email, email), columns: { address: true } });
    // An account already uses this email: the person is coming back, not signing up. Its wallet tells the app whether
    // that wallet is already on this phone (sign straight in) or needs its recovery phrase (new phone).
    return { proof: emailProof(email), email, existing: Boolean(account), address: account?.address ?? null };
  });
}

