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
import type { FastifyReply, FastifyRequest } from 'fastify';

import { env } from '../env.js';
import { HttpError } from '../http.js';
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

/** Starts a session for `address` after a successful sign-in. */
export async function startSession(req: FastifyRequest, reply: FastifyReply, address: string): Promise<SessionBody> {
  const client = clientOf(req);
  if (client === 'web' && !csrfOk(req)) throw new HttpError(403, 'csrf', 'This request did not come from the Stokd website');
  if (client === 'legacy' && env.LEGACY_SESSIONS) return { token: await issueSession(address.toLowerCase() as `0x${string}`) };
  return deliverTokens(req, reply, await startFamily(address));
}
