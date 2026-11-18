import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';

import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { db, schema } from '../db/client.js';
import { env } from '../env.js';
import { emailAddress, emailEnabled } from '../email/send.js';
import { codeMail } from '../email/codeMail.js';
import { checkEmail } from '../email/validate.js';
import { HttpError, parse } from '../http.js';

const CODE_TTL_MS = 10 * 60 * 1000;
// The app makes people wait 60 seconds; a few seconds of slack covers the trip to the server.
const RESEND_GAP_MS = 55 * 1000;
const MAX_ATTEMPTS = 5;
const PROOF_TTL_MS = 30 * 60 * 1000;

const hash = (email: string, code: string) => createHmac('sha256', env.JWT_SECRET).update(`code:${email}:${code}`).digest('hex');

/** A short-lived token saying "this person proved they own this email". Spent when the profile is created. */
export function emailProof(email: string) {
  const exp = Date.now() + PROOF_TTL_MS;
  const body = Buffer.from(`${email}|${exp}`).toString('base64url');
  const mac = createHmac('sha256', env.JWT_SECRET).update(`proof:${body}`).digest('base64url');
  return `${body}.${mac}`;
}

export function readEmailProof(token: string): string | null {
  const [body, mac] = token.split('.');
  if (!body || !mac) return null;
  const want = createHmac('sha256', env.JWT_SECRET).update(`proof:${body}`).digest('base64url');
  const a = Buffer.from(mac);
  const b = Buffer.from(want);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const [email, exp] = Buffer.from(body, 'base64url').toString().split('|');
  if (!email || !exp || Number(exp) < Date.now()) return null;
  return email;
}

/** Sign-up and sign-in email codes, sent and checked by Stokd itself. */
export async function emailAuthRoutes(app: FastifyInstance) {
  app.post('/v1/auth/email/send', { config: { rateLimit: { max: 6, timeWindow: '10 minutes' } } }, async (req) => {
    const { email: raw } = parse(z.object({ email: z.string().max(320) }), req.body);
    if (!emailEnabled) throw new HttpError(503, 'email_off', 'Email isn’t switched on for this build yet');
    const check = await checkEmail(raw);
    if (!check.ok) throw new HttpError(422, 'invalid_email', check.reason);
    const email = check.email.toLowerCase();

    const existing = await db.query.emailCodes.findFirst({ where: eq(schema.emailCodes.email, email) });
    if (existing && Date.now() - existing.sentAt.getTime() < RESEND_GAP_MS) {
      throw new HttpError(429, 'rate_limited', 'Wait a few seconds before asking for another code.');
    }

    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const row = { codeHash: hash(email, code), attempts: 0, sentAt: new Date(), expiresAt: new Date(Date.now() + CODE_TTL_MS) };
    await db.insert(schema.emailCodes).values({ email, ...row }).onConflictDoUpdate({ target: schema.emailCodes.email, set: row });
    await emailAddress(email, codeMail(code));
    return { sent: true };
  });

  app.post('/v1/auth/email/verify', { config: { rateLimit: { max: 20, timeWindow: '10 minutes' } } }, async (req) => {
    const body = parse(z.object({ email: z.string().max(320), code: z.string().regex(/^\d{6}$/) }), req.body);
    const email = body.email.trim().toLowerCase();
    const row = await db.query.emailCodes.findFirst({ where: eq(schema.emailCodes.email, email) });
    if (!row || row.expiresAt.getTime() < Date.now()) {
      throw new HttpError(401, 'code_expired', 'That code has expired. Ask for a new one.');
    }
    if (row.attempts >= MAX_ATTEMPTS) {
      await db.delete(schema.emailCodes).where(eq(schema.emailCodes.email, email));
      throw new HttpError(429, 'too_many_tries', 'Too many wrong codes. Ask for a new one.');
    }
    const a = Buffer.from(hash(email, body.code));
    const b = Buffer.from(row.codeHash);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      await db.update(schema.emailCodes).set({ attempts: row.attempts + 1 }).where(eq(schema.emailCodes.email, email));
      throw new HttpError(401, 'wrong_code', 'That code isn’t right.');
    }
    await db.delete(schema.emailCodes).where(eq(schema.emailCodes.email, email));
    const account = await db.query.users.findFirst({ where: eq(schema.users.email, email), columns: { address: true } });
    // An account already uses this email: the person is coming back, not signing up. Its wallet tells the app whether
    // that wallet is already on this phone (sign straight in) or needs its recovery phrase (new phone).
    return { proof: emailProof(email), email, existing: Boolean(account), address: account?.address ?? null };
  });
}

