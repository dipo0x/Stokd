import { isIP } from 'node:net';
import type { FastifyRequest } from 'fastify';
import { env } from './env.js';

/**
 * The caller's IP for rate limits, the geo check and logs.
 *
 * By default it is Fastify's `req.ip`, which trusts TRUST_PROXY_HOPS entries of X-Forwarded-For. When the edge in
 * front sets a header that holds the real client IP and overwrites whatever the client sent (Cloudflare's
 * True-Client-IP, in front of Render), name it in CLIENT_IP_HEADER and it is used instead. Only set that after
 * checking that a request carrying a made-up value for the header still logs your real IP: if the edge passes a
 * client's own value through, anyone could pick their IP. A missing or malformed value falls back to `req.ip`.
 */
export function clientIp(req: FastifyRequest): string {
  const name = env.CLIENT_IP_HEADER;
  if (name) {
    const raw = req.headers[name];
    const value = typeof raw === 'string' ? raw.trim() : undefined;
    if (value && isIP(value)) return value;
  }
  return req.ip;
}
