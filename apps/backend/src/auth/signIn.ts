/**
 * What every sign-in route (SIWE, passkey, phone pairing, dev) hands back once it knows the wallet.
 *
 * - The website (`X-Stokd-Client: web`) gets the two HttpOnly cookies and no token in the body, so no page
 *   script ever holds a credential. The sign-in itself must pass the CSRF check, so another site can't sign
 *   a visitor into an account it controls.
 * - The Expo app (`X-Stokd-Client: mobile`) gets a 15-minute access token and a 30-day refresh token in the
 *   body; it keeps both in the keychain (expo-secure-store).
 * - Builds that send neither get the old 30-day token while LEGACY_SESSIONS is on, and the mobile pair after.
 */
import { randomUUID } from 'node:crypto';

import type { FastifyReply, FastifyRequest } from 'fastify';

import { env } from '../env.js';
import { HttpError } from '../http.js';
import { alertAccount } from '../security/alerts.js';
import { requestMeta } from '../security/device.js';
import { recordSecurityEvent } from '../security/events.js';
import { setSessionCookies } from './cookies.js';
import { clientOf, csrfOk } from './csrf.js';
import { REFRESH_TTL_SECONDS, startFamily, type Issued } from './refreshTokens.js';
import { ACCESS_TTL_SECONDS, issueAccessToken, issueSession } from './session.js';

export type SessionBody = { token?: string; refreshToken?: string; expiresIn?: number };

/** Puts a fresh access token next to `issued` (a new family or a rotation) in the form this client takes. */
export async function deliverTokens(req: FastifyRequest, reply: FastifyReply, issued: Issued): Promise<SessionBody> {
  const accessToken = await issueAccessToken(issued.address, issued.familyId);
  if (clientOf(req) === 'web') {
    setSessionCookies(reply, {
      accessToken,
      accessTtlSeconds: ACCESS_TTL_SECONDS,
      refreshToken: issued.refreshToken,
      refreshTtlSeconds: REFRESH_TTL_SECONDS,
    });
    return {};
  }
  return { token: accessToken, refreshToken: issued.refreshToken, expiresIn: ACCESS_TTL_SECONDS };
}

/**
 * Starts a session for `address` after a successful sign-in. Every sign-in goes in the account activity log with
 * its device and country, and the owner is alerted by push and email (security/alerts.ts), as exchanges do: a
 * sign-in they didn't make is the first sign that someone else has their wallet or their session.
 */
export async function startSession(req: FastifyRequest, reply: FastifyReply, address: string): Promise<SessionBody> {
  const client = clientOf(req);
  if (client === 'web' && !csrfOk(req)) throw new HttpError(403, 'csrf', 'This request did not come from the Stokd website');
  const meta = requestMeta(req);
  if (client === 'legacy' && env.LEGACY_SESSIONS) {
    const token = await issueSession(address.toLowerCase() as `0x${string}`);
    await recordSecurityEvent(address, 'sign_in', meta);
    alertAccount(address, 'sign_in', meta, randomUUID());
    return { token };
  }
  const issued = await startFamily(address, meta);
  await recordSecurityEvent(address, 'sign_in', meta);
  alertAccount(address, 'sign_in', meta, issued.familyId);
  return deliverTokens(req, reply, issued);
}
