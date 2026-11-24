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
 * Sign up, with no account yet (the website, and the app's first step):
 *   POST /v1/auth/passkey/signup/options  -> creation options for a brand new passkey
 *   POST /v1/auth/passkey/signup/verify { response }  -> { token, address, user: null, wallet: 'passkey' }
 *   The account's address is a Coinbase Smart Wallet whose only owner is the passkey's P-256 public key,
 *   so the passkey is the wallet: no seed phrase. The address is counterfactual (the factory's
 *   getAddress on Base); the wallet is deployed with the first transaction.
 *
 * The passkeys belong to PASSKEY_RP_ID, which serves the apple-app-site-association file that lets the
 * iOS app (YCKKUWB4WD.xyz.stokd.app) use them. A sign-in says which wallet the account has: `passkey`
 * (the passkey owns it) or `phone` (a recovery-phrase wallet that lives on the phone).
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
import { cose, decodeCredentialPublicKey } from '@simplewebauthn/server/helpers';
import { and, eq, gt, lt } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { concat, getAddress, parseAbi, toHex, type Address } from 'viem';
import { z } from 'zod';

import { issueSession, requireAuth } from '../auth/session.js';
import { marketClient } from '../chain/market.js';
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

type Purpose = 'login' | 'register' | 'signup';

async function storeChallenge(challenge: string, purpose: Purpose, address: Address | null = null) {
  await db
    .insert(schema.passkeyChallenges)
    .values({ challenge, purpose, address, expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS) });
  // Opportunistic sweep so the table stays small without a cron.
  await db.delete(schema.passkeyChallenges).where(lt(schema.passkeyChallenges.expiresAt, new Date()));
}

/**
 * Deletes the challenge and returns its row, so a response can never be replayed. Throws if it is unknown,
 * expired, or was made for another ceremony.
 */
async function consumeChallenge(challenge: string, purpose: Purpose) {
  const [row] = await db
    .delete(schema.passkeyChallenges)
    .where(and(eq(schema.passkeyChallenges.challenge, challenge), gt(schema.passkeyChallenges.expiresAt, new Date())))
    .returning();
  if (!row) throw new HttpError(401, 'invalid_challenge', 'This passkey request expired. Try again.');
  if (row.purpose !== purpose) throw new HttpError(401, 'invalid_challenge', 'This passkey request was for something else. Try again.');
  return row;
}

/** Coinbase Smart Wallet factory v1.1, the same address on every chain. */
const SMART_WALLET_FACTORY = '0xba5ed110efdba3d005bfc882d75358acbbb85842';
const factoryAbi = parseAbi(['function getAddress(bytes[] owners, uint256 nonce) view returns (address)']);

/**
 * The smart wallet a passkey owns: the factory's address for owners = [x || y] (the P-256 public key, 64 bytes)
 * and nonce 0. Same encoding viem's toCoinbaseSmartAccount uses for a WebAuthn owner, so the web can sign with it.
 */
async function smartWalletFor(coseKey: Uint8Array): Promise<Address> {
  const key = decodeCredentialPublicKey(new Uint8Array(coseKey)) as cose.COSEPublicKeyEC2;
  const x = key.get(cose.COSEKEYS.x);
  const y = key.get(cose.COSEKEYS.y);
  if (key.get(cose.COSEKEYS.alg) !== cose.COSEALG.ES256 || x?.length !== 32 || y?.length !== 32) {
    throw new HttpError(400, 'unsupported_passkey', 'This passkey can’t hold a wallet. Use a phone or computer passkey.');
  }
  const owner = toHex(concat([x, y]));
  const address = await marketClient.readContract({
    address: SMART_WALLET_FACTORY,
    abi: factoryAbi,
    functionName: 'getAddress',
    args: [[owner], 0n],
  });
  return getAddress(address).toLowerCase() as Address;
}

async function verifyNewPasskey(response: Record<string, unknown>, challenge: string, log: { warn: (o: object, m: string) => void }) {
  try {
    const verification = await verifyRegistrationResponse({
      response: response as unknown as RegistrationResponseJSON,
      expectedChallenge: challenge,
      expectedOrigin: env.PASSKEY_ORIGINS,
      expectedRPID: env.PASSKEY_RP_ID,
      requireUserVerification: true,
    });
    if (verification.verified) return verification.registrationInfo;
  } catch (err) {
    log.warn({ err: (err as Error).message }, 'passkey registration failed to verify');
  }
  throw new HttpError(400, 'invalid_passkey', 'The passkey could not be verified');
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
    await storeChallenge(options.challenge, 'register', address);
    return options;
  });

  app.post('/v1/auth/passkey/register/verify', { ...limit, preHandler: requireAuth }, async (req) => {
    const { response } = parse(credentialBody, req.body);
    const challenge = challengeOf(response);
    const row = await consumeChallenge(challenge, 'register');
    if (row.address !== req.address) throw new HttpError(401, 'invalid_challenge', 'This passkey request belongs to another account');

    const { credential, credentialBackedUp } = await verifyNewPasskey(response, challenge, req.log);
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

  // Forgets one of the signed-in account's passkeys (the app drops the one it just made when the email turns
  // out to belong to another account). A passkey that owns the wallet is never removed: it is the only key.
  app.delete('/v1/auth/passkey/:id', { ...limit, preHandler: requireAuth }, async (req) => {
    const { id } = parse(z.object({ id: z.string().min(1).max(1024) }), req.params);
    const removed = await db
      .delete(schema.passkeys)
      .where(and(eq(schema.passkeys.id, id), eq(schema.passkeys.address, req.address), eq(schema.passkeys.isWallet, false)))
      .returning({ id: schema.passkeys.id });
    return { removed: removed.length };
  });

  app.post('/v1/auth/passkey/signup/options', limit, async () => {
    const options = await generateRegistrationOptions({
      rpName: RP_NAME,
      rpID: env.PASSKEY_RP_ID,
      // No account yet: a random handle, never the email or address. The name is what the passwords app shows.
      userName: 'Stokd',
      userDisplayName: 'Stokd',
      attestationType: 'none',
      // The wallet checks P-256 (ES256) signatures only.
      supportedAlgorithmIDs: [cose.COSEALG.ES256],
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    });
    await storeChallenge(options.challenge, 'signup');
    return options;
  });

  app.post('/v1/auth/passkey/signup/verify', limit, async (req) => {
    const { response } = parse(credentialBody, req.body);
    const challenge = challengeOf(response);
    await consumeChallenge(challenge, 'signup');
    const { credential, credentialBackedUp } = await verifyNewPasskey(response, challenge, req.log);

    const address = await smartWalletFor(credential.publicKey);
    const [saved] = await db
      .insert(schema.passkeys)
      .values({
        id: credential.id,
        address,
        publicKey: Buffer.from(credential.publicKey).toString('base64url'),
        counter: credential.counter,
        transports: credential.transports?.join(',') ?? null,
        backedUp: credentialBackedUp,
        isWallet: true,
      })
      .onConflictDoNothing()
      .returning({ id: schema.passkeys.id });
    if (!saved) throw new HttpError(409, 'passkey_exists', 'This passkey is already saved. Sign in with it instead.');

    const user = await db.query.users.findFirst({ where: eq(schema.users.address, address) });
    return { token: await issueSession(address), address, user: user ? toUser(user) : null, wallet: 'passkey' as const };
  });

  app.post('/v1/auth/passkey/login/options', limit, async () => {
    // No allow list: the OS offers whichever Stokd passkey this person has (discoverable credentials).
    const options = await generateAuthenticationOptions({ rpID: env.PASSKEY_RP_ID, userVerification: 'required' });
    await storeChallenge(options.challenge, 'login');
    return options;
  });

  app.post('/v1/auth/passkey/login/verify', limit, async (req) => {
    const { response } = parse(credentialBody, req.body);
    const challenge = challengeOf(response);
    await consumeChallenge(challenge, 'login');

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
    return {
      token: await issueSession(address),
      address,
      user: user ? toUser(user) : null,
      wallet: passkey.isWallet ? ('passkey' as const) : ('phone' as const),
    };
  });
}
