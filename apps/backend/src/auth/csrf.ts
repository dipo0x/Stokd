/**
 * CSRF guard for requests the website authenticates with its session cookies. The cookies are SameSite=Lax,
 * which already keeps them off cross-site POSTs; this is the second lock. A state-changing request riding on a
 * cookie must come from one of the CORS_ORIGINS, exactly, and carry `X-Stokd-Client: web`. A custom header
 * can't be added by a plain HTML form, and a cross-origin script can't send it without passing CORS first.
 * Bearer requests (the Expo app) carry no ambient credential, so they don't need it.
 */
import type { FastifyRequest } from 'fastify';

import { env } from '../env.js';

export const CLIENT_HEADER = 'x-stokd-client';
const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Whether `origin` is listed in CORS_ORIGINS, compared exactly. */
export function allowedOrigin(origin: string | undefined): boolean {
  if (!origin) return false;
  return env.CORS_ORIGINS.some((o) => typeof o === 'string' && o === origin);
}

/** Who is calling, from X-Stokd-Client: the website, the Expo app, or an older build that doesn't say. */
export function clientOf(req: FastifyRequest): 'web' | 'mobile' | 'legacy' {
  const v = req.headers[CLIENT_HEADER];
  return v === 'web' ? 'web' : v === 'mobile' ? 'mobile' : 'legacy';
}

/** True when the request is safe to act on with cookie credentials (see above). Read-only methods always are. */
export function csrfOk(req: FastifyRequest): boolean {
  if (SAFE.has(req.method)) return true;
  const origin = req.headers.origin;
  return clientOf(req) === 'web' && allowedOrigin(typeof origin === 'string' ? origin : undefined);
}
