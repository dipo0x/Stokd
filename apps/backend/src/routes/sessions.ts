/**
 * Session renewal and sign-out for refresh-token sessions (auth/refreshTokens.ts). Not under /v1: the
 * website's refresh cookie has Path=/auth, so the browser sends it to these two routes and nowhere else.
 *
 * POST /auth/refresh  The website sends its stokd_rt cookie; the Expo app sends { refreshToken }. The token
 *                     is spent and a new pair comes back (new cookies, or a new body). A token used twice
 *                     revokes its whole family. An Expo build that still holds an old 30-day token (and no
 *                     refresh token) can swap it here, once, for a refresh family.
 * POST /auth/logout   Revokes this sign-in's family and clears the cookies. Always 204.
 *
 * Sign out everywhere stays POST /v1/auth/logout (routes/auth.ts).
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import { clearSessionCookies, readCookie, REFRESH_COOKIE } from '../auth/cookies.js';
import { clientOf, csrfOk } from '../auth/csrf.js';
import { familyOf, hashRefreshToken, revokeFamily, rotate, startFamily } from '../auth/refreshTokens.js';
import { readCutoff, requireAuth, revokedSince } from '../auth/session.js';
import { deliverTokens } from '../auth/signIn.js';
import { parse } from '../http.js';
import { alertAccount } from '../security/alerts.js';
import { requestMeta } from '../security/device.js';
import { recordSecurityEvent } from '../security/events.js';

const body = z.object({ refreshToken: z.string().min(20).max(200).optional() }).default({});

const csrfRejected = (reply: FastifyReply) =>
  reply.code(403).send({ error: 'csrf', message: 'This request did not come from the Stokd website' });

/** The refresh token of this request: the cookie (CSRF-checked), else the body. `null` means CSRF failed. */
function presentedToken(req: FastifyRequest): { token?: string; viaCookie: boolean } | null {
  const fromCookie = readCookie(req, REFRESH_COOKIE);
  if (fromCookie) return csrfOk(req) ? { token: fromCookie, viaCookie: true } : null;
  return { token: parse(body, req.body ?? undefined).refreshToken, viaCookie: false };
}

export async function sessionRoutes(app: FastifyInstance) {
  app.post('/auth/refresh', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
    const presented = presentedToken(req);
    if (!presented) return csrfRejected(reply);

    if (!presented.token) {
      // One-time upgrade for Expo builds updated from the 30-day token: prove it, get a refresh family.
      if (clientOf(req) !== 'mobile' || !req.headers.authorization) {
        return reply.code(401).send({ error: 'unauthorized', message: 'Missing refresh token' });
      }
      await requireAuth(req, reply);
      if (reply.sent) return reply;
      if (req.sessionFamily !== null) return reply.code(401).send({ error: 'unauthorized', message: 'Missing refresh token' });
      // requireAuth reads the sign-out cutoff through a cache; a session revoked seconds ago must not upgrade.
      if (await revokedSince(req.address, req.sessionIssuedAt)) {
        return reply.code(401).send({ error: 'session_revoked', message: 'This session was signed out. Sign in again.' });
      }
      return { ...(await deliverTokens(req, reply, await startFamily(req.address, requestMeta(req)))), address: req.address };
    }

    const rotated = await rotate(presented.token, readCutoff);
    if (!rotated.ok) {
      if (presented.viaCookie) clearSessionCookies(reply);
      if (rotated.reason === 'reused') {
        req.log.warn({ reason: rotated.reason }, 'refresh token reused: family revoked');
        // Two parties held one token: someone copied a session. The owner hears about it, and it is in their log.
        if (rotated.address) {
          const meta = requestMeta(req);
          await recordSecurityEvent(rotated.address, 'session_stolen', meta);
          alertAccount(rotated.address, 'session_stolen', meta, hashRefreshToken(presented.token));
        }
      }
      const revoked = rotated.reason === 'reused' || rotated.reason === 'revoked';
      return reply.code(401).send(
        revoked
          ? { error: 'session_revoked', message: 'This session was signed out. Sign in again.' }
          : { error: 'unauthorized', message: 'Invalid or expired refresh token' },
      );
    }
    return { ...(await deliverTokens(req, reply, rotated)), address: rotated.address };
  });

  app.post('/auth/logout', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const presented = presentedToken(req);
    if (!presented) return csrfRejected(reply);
    const family = presented.token ? await familyOf(presented.token) : null;
    if (family) await revokeFamily(family);
    if (presented.viaCookie || clientOf(req) === 'web') clearSessionCookies(reply);
    return reply.code(204).send();
  });
}
