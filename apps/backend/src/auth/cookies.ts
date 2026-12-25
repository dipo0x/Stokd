/**
 * The website's session cookies. Both are HttpOnly (page scripts can't read them), Secure, SameSite=Lax and
 * host-only: no Domain attribute, so the browser sends them to api.stokdapp.xyz alone, never to another
 * subdomain. The refresh token's Path is /auth, so it only travels to /auth/refresh and /auth/logout.
 * The Expo app never gets cookies: it keeps its tokens in the keychain and sends a Bearer header.
 */
import type { FastifyReply, FastifyRequest } from 'fastify';

export const ACCESS_COOKIE = 'stokd_at';
export const REFRESH_COOKIE = 'stokd_rt';
const ACCESS_PATH = '/';
const REFRESH_PATH = '/auth';

/** The value of one cookie the request carries, or undefined. */
export function readCookie(req: FastifyRequest, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() !== name) continue;
    const value = part.slice(eq + 1).trim();
    try {
      return decodeURIComponent(value) || undefined;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function cookie(name: string, value: string, path: string, maxAgeSeconds: number) {
  return `${name}=${encodeURIComponent(value)}; Path=${path}; Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}; HttpOnly; Secure; SameSite=Lax`;
}

/** Appends Set-Cookie headers, keeping any already on the reply. */
function append(reply: FastifyReply, values: string[]) {
  const existing = reply.getHeader('set-cookie');
  const kept = existing === undefined ? [] : Array.isArray(existing) ? existing.map(String) : [String(existing)];
  reply.header('set-cookie', [...kept, ...values]);
}

/** Sets both session cookies. */
export function setSessionCookies(
  reply: FastifyReply,
  tokens: { accessToken: string; accessTtlSeconds: number; refreshToken: string; refreshTtlSeconds: number },
) {
  append(reply, [
    cookie(ACCESS_COOKIE, tokens.accessToken, ACCESS_PATH, tokens.accessTtlSeconds),
    cookie(REFRESH_COOKIE, tokens.refreshToken, REFRESH_PATH, tokens.refreshTtlSeconds),
  ]);
}

/** Tells the browser to drop both session cookies (same name and Path, expired). */
export function clearSessionCookies(reply: FastifyReply) {
  append(reply, [cookie(ACCESS_COOKIE, '', ACCESS_PATH, 0), cookie(REFRESH_COOKIE, '', REFRESH_PATH, 0)]);
}
