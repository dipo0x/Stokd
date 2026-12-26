/**
 * Sign-In With Ethereum against the user's Base Account (passkey smart wallet).
 *
 * 1. App connects the Base Account (eth_requestAccounts) to learn the address.
 * 2. GET  /v1/auth/nonce?address=0x… -> { nonce, chainId, message }
 *    With an address, the server also writes the SIWE message so the app only signs it.
 * 3. App asks Base Account to personal_sign that message.
 * 4. POST /v1/auth/verify { message, signature } -> { address, user } plus the session (auth/signIn.ts):
 *    cookies for the website, { token, refreshToken } for the app, { token } for older builds.
 *
 * Signatures from undeployed smart wallets are ERC-6492 wrapped; viem's
 * verifySiweMessage handles those as well as ERC-1271 and plain EOAs.
 */
import { randomBytes } from 'node:crypto';

import { and, eq, gt, lt } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { getAddress, type Address, type Hex } from 'viem';
import { createSiweMessage, generateSiweNonce, parseSiweMessage } from 'viem/siwe';
import { z } from 'zod';

import { issueSession, requireAuth, revokeSessions, revokedSince } from '../auth/session.js';
import { startSession } from '../auth/signIn.js';
import { clearSessionCookies } from '../auth/cookies.js';
import { publicClient } from '../chain/client.js';
import { marketClient } from '../chain/market.js';
import { db, schema } from '../db/client.js';
import { env } from '../env.js';
import { addressParam, HttpError, parse } from '../http.js';
import { requestMeta } from '../security/device.js';
import { recordSecurityEvent } from '../security/events.js';
import { toUser } from './users.js';

const NONCE_TTL_MS = 10 * 60 * 1000;

const verifyBody = z.object({
  message: z.string().min(1).max(4096),
  signature: z.string().regex(/^0x[0-9a-fA-F]*$/),
});

const allowedDomains = new Set(
  [env.SIWE_DOMAIN, ...env.SIWE_EXTRA_DOMAINS.split(',')].map((d) => d.trim()).filter(Boolean),
);

export async function authRoutes(app: FastifyInstance) {
  app.get('/v1/auth/nonce', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const { address } = parse(z.object({ address: addressParam.optional() }), req.query);
    const nonce = generateSiweNonce();
    const expiresAt = new Date(Date.now() + NONCE_TTL_MS);
    await db.insert(schema.authNonces).values({ nonce, expiresAt });
    // Opportunistic sweep so the table stays small without a cron.
    await db.delete(schema.authNonces).where(lt(schema.authNonces.expiresAt, new Date()));

    const message = address
      ? createSiweMessage({
          domain: env.SIWE_DOMAIN,
          uri: `https://${env.SIWE_DOMAIN}`,
          address: getAddress(address),
          chainId: env.CHAIN_ID,
          nonce,
          version: '1',
          statement: 'Sign in to Stokd.',
          issuedAt: new Date(),
          expirationTime: expiresAt,
        })
      : undefined;
    return { nonce, chainId: env.CHAIN_ID, message };
  });

  app.post('/v1/auth/verify', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { message, signature } = parse(verifyBody, req.body);

    const fields = parseSiweMessage(message);
    if (!fields.address || !fields.nonce) throw new HttpError(400, 'invalid_message', 'Not a SIWE message');
    // A message the wallet writes itself (one-trip sign-in) names the wallet's own domain. Only Stokd's
    // domain and the listed wallet domains are accepted: an unknown site must not be able to collect
    // a signature on a message it got from us and replay it here.
    if (!fields.domain || !allowedDomains.has(fields.domain)) {
      req.log.warn({ domain: fields.domain }, 'sign-in message with an unexpected domain');
      throw new HttpError(400, 'invalid_message', 'Wrong domain');
    }
    // The message this server writes always carries its own URI; anything else under our domain was not ours.
    if (fields.domain === env.SIWE_DOMAIN && fields.uri !== `https://${env.SIWE_DOMAIN}`) {
      throw new HttpError(400, 'invalid_message', 'Wrong URI');
    }
    if (fields.chainId !== env.CHAIN_ID) throw new HttpError(400, 'invalid_message', 'Wrong chain');

    // Consume the nonce first so a signature can never be replayed, even if it fails to verify.
    const consumed = await db
      .delete(schema.authNonces)
      .where(and(eq(schema.authNonces.nonce, fields.nonce), gt(schema.authNonces.expiresAt, new Date())))
      .returning();
    if (consumed.length === 0) throw new HttpError(401, 'invalid_nonce', 'Nonce is unknown or expired');

    // Passkey (smart) wallets are checked on-chain, on the chain they signed for. Sign-in is on Base
    // mainnet even while the squads run on a testnet, so verify there, not on the squad chain.
    const verifier = env.CHAIN_ID === 8453 ? marketClient : publicClient;
    const valid = await verifier.verifySiweMessage({
      message,
      signature: signature as Hex,
      domain: fields.domain,
      nonce: fields.nonce,
    });
    if (!valid) throw new HttpError(401, 'invalid_signature', 'Signature does not match the message');

    const address = fields.address.toLowerCase() as Address;
    const user = await db.query.users.findFirst({ where: eq(schema.users.address, address) });

    return {
      ...(await startSession(req, reply, address)),
      address,
      /** null means the app should show the "Make it yours" profile step. */
      user: user ? toUser(user) : null,
    };
  });

  // What the wallet answered during sign-in, so a flow that falls back to two steps can be diagnosed from the
  // server log. Shapes and short error codes only: never addresses, signatures or tokens.
  app.post('/v1/diag/auth', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { event, detail } = parse(z.object({ event: z.string().max(40), detail: z.string().max(240).default('') }), req.body);
    req.log.info({ diag: 'auth', event, detail }, 'app sign-in diagnostic');
    return reply.code(204).send();
  });

  // Sliding session: the app swaps its token for a fresh 30-day one on every launch, so anyone who
  // opens Stokd at least once a month never has to sign in again. requireAuth rejects a token issued
  // before the wallet's sign-out cutoff, so a revoked session can't refresh itself back to life.
  // Refreshing does not move the cutoff: the wallet's other devices stay signed in.
  // requireAuth reads the cutoff through a one-minute cache. A refresh mints a token that outlives that
  // minute, so it re-reads the cutoff from the database first: a session revoked seconds ago (on another
  // instance, or while Redis missed the delete) must not be able to renew itself.
  // Only for the old 30-day tokens (LEGACY_SESSIONS): a 15-minute access token, or the website's cookie, must
  // renew through POST /auth/refresh, which spends a refresh token. Swapping one here would skip the rotation.
  app.post('/v1/auth/refresh', { preHandler: requireAuth, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
    if (req.sessionFamily !== null) {
      return reply.code(400).send({ error: 'use_auth_refresh', message: 'Renew this session with POST /auth/refresh' });
    }
    if (await revokedSince(req.address, req.sessionIssuedAt)) {
      return reply.code(401).send({ error: 'session_revoked', message: 'This session was signed out. Sign in again.' });
    }
    return { token: await issueSession(req.address), address: req.address };
  });

  // Sign out everywhere: every session this wallet holds, on every device, stops working (within the
  // cutoff cache's minute at worst, on other API instances racing the write). A wallet with no profile
  // row has nowhere to keep the cutoff; its tokens run to expiry, and the client forgets its copy.
  app.post('/v1/auth/logout', { preHandler: requireAuth, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
    const revoked = await revokeSessions(req.address);
    await recordSecurityEvent(req.address, 'signed_out_everywhere', requestMeta(req));
    req.log.info({ revoked }, 'signed out everywhere');
    clearSessionCookies(reply);
    return reply.code(204).send();
  });

  // Stand-in for the passkey until the app carries Base Account. Trusts whatever address it is
  // given (or makes one up), so it only exists when DEV_AUTH is on, which env.ts forbids in production.
  if (env.DEV_AUTH) {
    app.log.warn('DEV_AUTH is on: POST /v1/auth/dev issues sessions without a signature');

    app.post('/v1/auth/dev', async (req, reply) => {
      const { address } = parse(z.object({ address: addressParam.optional() }), req.body ?? {});
      const resolved = (address ?? `0x${randomBytes(20).toString('hex')}`) as Address;
      const user = await db.query.users.findFirst({ where: eq(schema.users.address, resolved) });
      return { ...(await startSession(req, reply, resolved)), address: resolved, user: user ? toUser(user) : null };
    });
  }
}
