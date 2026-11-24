/**
 * Passkey (WebAuthn) sign-in for the app.
 *
 * Register, once signed in (the wallet already proved it owns the address):
 *   POST /v1/auth/passkey/register/options  -> creation options for the OS passkey sheet
 *   POST /v1/auth/passkey/register/verify { response }  -> { ok, id }
 *
 * Sign in, with no session (Face ID picks the passkey; no email or address needed):
 *   POST /v1/auth/passkey/login/options  -> request options (discoverable, empty allow list)
 *   POST /v1/auth/passkey/login/verify { response }  -> { token, address, user }, same as /v1/auth/verify
 *
 * The passkeys belong to PASSKEY_RP_ID, which serves the apple-app-site-association file that lets the
 * iOS app (YCKKUWB4WD.xyz.stokd.app) use them. The session a passkey gets is the same as a wallet
 * sign-in; moving money still needs the wallet on the phone.
 */
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { and, eq, gt, lt } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Address } from 'viem';
import { z } from 'zod';

import { issueSession, requireAuth } from '../auth/session.js';
import { db, schema } from '../db/client.js';
import { env } from '../env.js';
import { HttpError, parse } from '../http.js';
import { toUser } from './users.js';

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const RP_NAME = 'Stokd';

/** The JSON a passkey library hands back. Checked in depth by @simplewebauthn; this only bounds it. */
const credentialBody = z.object({
  response: z
    .object({
      id: z.string().min(1).max(1024),
      rawId: z.string().max(1024).optional(),
      type: z.string().optional(),
      response: z.record(z.string(), z.unknown()),
    })
    .passthrough(),
});

/** Pulls the challenge out of clientDataJSON so it can be looked up and consumed before verifying. */
function challengeOf(response: { response: Record<string, unknown> }): string {
  const raw = response.response.clientDataJSON;
  if (typeof raw !== 'string') throw new HttpError(400, 'invalid_passkey', 'Missing client data');
  try {
    const data = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as { challenge?: unknown };
    if (typeof data.challenge !== 'string' || !data.challenge) throw new Error('no challenge');
    return data.challenge;
  } catch {
    throw new HttpError(400, 'invalid_passkey', 'Unreadable client data');
  }
}

async function storeChallenge(challenge: string, address: Address | null) {
  await db.insert(schema.passkeyChallenges).values({ challenge, address, expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS) });
  // Opportunistic sweep so the table stays small without a cron.
  await db.delete(schema.passkeyChallenges).where(lt(schema.passkeyChallenges.expiresAt, new Date()));
}

/** Deletes the challenge and returns its row, so a response can never be replayed. Throws if unknown or expired. */
async function consumeChallenge(challenge: string) {
  const [row] = await db
    .delete(schema.passkeyChallenges)
    .where(and(eq(schema.passkeyChallenges.challenge, challenge), gt(schema.passkeyChallenges.expiresAt, new Date())))
    .returning();
  if (!row) throw new HttpError(401, 'invalid_challenge', 'This passkey request expired. Try again.');
  return row;
}

const transportsOf = (value: string | null) =>
  value ? (value.split(',').filter(Boolean) as AuthenticatorTransport[]) : undefined;

export async function passkeyRoutes(app: FastifyInstance) {
  const limit = { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } };

  // How many passkeys the signed-in account has, so onboarding only offers to make one when there is none.
  app.get('/v1/auth/passkey', { preHandler: requireAuth }, async (req) => {
    const rows = await db.select({ id: schema.passkeys.id }).from(schema.passkeys).where(eq(schema.passkeys.address, req.address));
    return { count: rows.length };
  });

  app.post('/v1/auth/passkey/register/options', { ...limit, preHandler: requireAuth }, async (req) => {
    const address = req.address;
    const [user, existing] = await Promise.all([
      db.query.users.findFirst({ where: eq(schema.users.address, address) }),
      db.select({ id: schema.passkeys.id, transports: schema.passkeys.transports }).from(schema.passkeys).where(eq(schema.passkeys.address, address)),
    ]);
    const short = `${address.slice(0, 6)}…${address.slice(-4)}`;
    const name = user?.handle ? `@${user.handle}` : short;

    const options = await generateRegistrationOptions({
      rpName: RP_NAME,
      rpID: env.PASSKEY_RP_ID,
      // The user handle the passkey carries. The user's id, not the address or email, so it says nothing.
      userID: new TextEncoder().encode(user?.id ?? address),
      userName: name,
      userDisplayName: user?.handle ? `@${user.handle}` : `Stokd ${short}`,
      attestationType: 'none',
      // One passkey per authenticator: the OS says "already saved" instead of making a second.
      excludeCredentials: existing.map((c) => ({ id: c.id, transports: transportsOf(c.transports) })),
      authenticatorSelection: { residentKey: 'required', userVerification: 'required', authenticatorAttachment: 'platform' },
    });
    await storeChallenge(options.challenge, address);
    return options;
  });

  app.post('/v1/auth/passkey/register/verify', { ...limit, preHandler: requireAuth }, async (req) => {
    const { response } = parse(credentialBody, req.body);
    const challenge = challengeOf(response);
    const row = await consumeChallenge(challenge);
    if (row.address !== req.address) throw new HttpError(401, 'invalid_challenge', 'This passkey request belongs to another account');

    let verification;
    try {
      verification = await verifyRegistrationResponse({
        response: response as unknown as RegistrationResponseJSON,
        expectedChallenge: challenge,
        expectedOrigin: env.PASSKEY_ORIGINS,
        expectedRPID: env.PASSKEY_RP_ID,
        requireUserVerification: true,
      });
    } catch (err) {
      req.log.warn({ err: (err as Error).message }, 'passkey registration failed to verify');
      throw new HttpError(400, 'invalid_passkey', 'The passkey could not be verified');
    }
    if (!verification.verified) throw new HttpError(400, 'invalid_passkey', 'The passkey could not be verified');

    const { credential, credentialBackedUp } = verification.registrationInfo;
    await db
      .insert(schema.passkeys)
      .values({
        id: credential.id,
        address: req.address,
        publicKey: Buffer.from(credential.publicKey).toString('base64url'),
        counter: credential.counter,
        transports: credential.transports?.join(',') ?? null,
        backedUp: credentialBackedUp,
      })
      .onConflictDoNothing();
    return { ok: true, id: credential.id };
  });

  app.post('/v1/auth/passkey/login/options', limit, async () => {
    // No allow list: the OS offers whichever Stokd passkey this person has (discoverable credentials).
    const options = await generateAuthenticationOptions({ rpID: env.PASSKEY_RP_ID, userVerification: 'required' });
    await storeChallenge(options.challenge, null);
    return options;
  });

  app.post('/v1/auth/passkey/login/verify', limit, async (req) => {
    const { response } = parse(credentialBody, req.body);
    const challenge = challengeOf(response);
    const row = await consumeChallenge(challenge);
    if (row.address !== null) throw new HttpError(401, 'invalid_challenge', 'Not a sign-in request');

    const passkey = await db.query.passkeys.findFirst({ where: eq(schema.passkeys.id, response.id) });
    if (!passkey) throw new HttpError(401, 'unknown_passkey', 'Stokd doesn’t know this passkey. Sign in with your email instead.');

    let verification;
    try {
      verification = await verifyAuthenticationResponse({
        response: response as unknown as AuthenticationResponseJSON,
        expectedChallenge: challenge,
        expectedOrigin: env.PASSKEY_ORIGINS,
        expectedRPID: env.PASSKEY_RP_ID,
        requireUserVerification: true,
        credential: {
          id: passkey.id,
          publicKey: new Uint8Array(Buffer.from(passkey.publicKey, 'base64url')),
          counter: passkey.counter,
          transports: transportsOf(passkey.transports),
        },
      });
    } catch (err) {
      req.log.warn({ err: (err as Error).message }, 'passkey sign-in failed to verify');
      throw new HttpError(401, 'invalid_passkey', 'The passkey could not be verified');
    }
    if (!verification.verified) throw new HttpError(401, 'invalid_passkey', 'The passkey could not be verified');

    await db
      .update(schema.passkeys)
      .set({ counter: verification.authenticationInfo.newCounter, lastUsedAt: new Date() })
      .where(eq(schema.passkeys.id, passkey.id));

    const address = passkey.address as Address;
    const user = await db.query.users.findFirst({ where: eq(schema.users.address, address) });
    return { token: await issueSession(address), address, user: user ? toUser(user) : null };
  });
}
