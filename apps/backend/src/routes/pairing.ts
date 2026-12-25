/**
 * "Stokd on iPhone": sign in on the website by scanning a QR with the phone that is already signed in.
 *
 *   POST /v1/auth/pair/start                    website  -> { id, secret, link, expiresAt }
 *   GET  /v1/auth/pair/:id      (signed in)     phone    -> { device, expiresAt }   what it is about to approve
 *   POST /v1/auth/pair/:id/approve (signed in)  phone    -> { ok }
 *   POST /v1/auth/pair/:id/decline (signed in)  phone    -> { ok }
 *   POST /v1/auth/pair/:id/claim { secret }     website  -> { status } or, once approved, { status, token, address, user }
 *
 * The QR carries only the id. The secret never leaves the website that asked, so someone who photographs
 * the QR can approve it (into the website's account) but can never collect the session. The session is
 * handed out once. The phone shows which browser asked before anyone approves.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import { and, eq, gt, isNotNull, isNull, lt } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Address } from 'viem';
import { z } from 'zod';

import { requireAuth } from '../auth/session.js';
import { startSession } from '../auth/signIn.js';
import { db, schema } from '../db/client.js';
import { HttpError, parse } from '../http.js';
import { toUser } from './users.js';

const { devicePairings } = schema;
const TTL_MS = 3 * 60 * 1000;
const idParam = z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{20,64}$/) });

const hash = (secret: string) => createHash('sha256').update(secret).digest('base64url');

/** "Chrome on Mac" from the User-Agent. Only a label for the phone; never trusted for anything. */
export function describeDevice(ua: string | undefined): string {
  const s = ua ?? '';
  const browser = /Edg\//.test(s)
    ? 'Edge'
    : /OPR\//.test(s)
      ? 'Opera'
      : /Firefox\//.test(s)
        ? 'Firefox'
        : /Chrome\//.test(s)
          ? 'Chrome'
          : /Safari\//.test(s)
            ? 'Safari'
            : 'A browser';
  const os = /iPhone|iPad/.test(s)
    ? 'iPhone'
    : /Android/.test(s)
      ? 'Android'
      : /Mac OS X|Macintosh/.test(s)
        ? 'Mac'
        : /Windows/.test(s)
          ? 'Windows'
          : /CrOS/.test(s)
            ? 'Chromebook'
            : /Linux/.test(s)
              ? 'Linux'
              : null;
  return os ? `${browser} on ${os}` : browser;
}

/** A pairing the phone may still act on: not expired, not approved, not declined. */
async function openPairing(id: string) {
  const row = await db.query.devicePairings.findFirst({
    where: and(eq(devicePairings.id, id), gt(devicePairings.expiresAt, new Date()), isNull(devicePairings.approvedAt), isNull(devicePairings.declinedAt)),
  });
  if (!row) throw new HttpError(404, 'pairing_expired', 'This code expired. Refresh the page on your computer and scan again.');
  return row;
}

export async function pairingRoutes(app: FastifyInstance) {
  app.post('/v1/auth/pair/start', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const id = randomBytes(18).toString('base64url');
    const secret = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + TTL_MS);
    await db.insert(devicePairings).values({ id, secretHash: hash(secret), device: describeDevice(req.headers['user-agent']), expiresAt });
    // Opportunistic sweep so the table stays small without a cron.
    await db.delete(devicePairings).where(lt(devicePairings.expiresAt, new Date(Date.now() - 60 * 60 * 1000)));
    return { id, secret, link: `stokd://pair?id=${id}`, expiresAt };
  });

  app.get('/v1/auth/pair/:id', { preHandler: requireAuth, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const { id } = parse(idParam, req.params);
    const row = await openPairing(id);
    return { device: row.device, createdAt: row.createdAt, expiresAt: row.expiresAt };
  });

  app.post('/v1/auth/pair/:id/approve', { preHandler: requireAuth, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const { id } = parse(idParam, req.params);
    const [row] = await db
      .update(devicePairings)
      .set({ address: req.address, approvedAt: new Date() })
      .where(and(eq(devicePairings.id, id), gt(devicePairings.expiresAt, new Date()), isNull(devicePairings.approvedAt), isNull(devicePairings.declinedAt)))
      .returning({ id: devicePairings.id });
    if (!row) throw new HttpError(404, 'pairing_expired', 'This code expired. Refresh the page on your computer and scan again.');
    return { ok: true };
  });

  app.post('/v1/auth/pair/:id/decline', { preHandler: requireAuth, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const { id } = parse(idParam, req.params);
    await db
      .update(devicePairings)
      .set({ declinedAt: new Date() })
      .where(and(eq(devicePairings.id, id), isNull(devicePairings.approvedAt), isNull(devicePairings.declinedAt)));
    return { ok: true };
  });

  // The website polls this every couple of seconds while the QR is on screen.
  app.post('/v1/auth/pair/:id/claim', { config: { rateLimit: { max: 90, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { id } = parse(idParam, req.params);
    const { secret } = parse(z.object({ secret: z.string().min(20).max(128) }), req.body);
    const row = await db.query.devicePairings.findFirst({ where: eq(devicePairings.id, id) });
    const given = Buffer.from(hash(secret));
    const known = Buffer.from(row?.secretHash ?? '');
    if (!row || given.length !== known.length || !timingSafeEqual(given, known)) throw new HttpError(404, 'pairing_expired', 'This code expired');
    if (row.declinedAt) return { status: 'declined' as const };
    if (row.claimedAt) throw new HttpError(404, 'pairing_expired', 'This code was already used');
    if (!row.approvedAt || !row.address) return { status: row.expiresAt > new Date() ? ('pending' as const) : ('expired' as const) };

    // Take it exactly once, even if two polls land together.
    const [taken] = await db
      .update(devicePairings)
      .set({ claimedAt: new Date() })
      .where(and(eq(devicePairings.id, id), isNull(devicePairings.claimedAt), isNotNull(devicePairings.approvedAt)))
      .returning({ address: devicePairings.address });
    if (!taken?.address) throw new HttpError(404, 'pairing_expired', 'This code was already used');
    const address = taken.address as Address;
    const user = await db.query.users.findFirst({ where: eq(schema.users.address, address) });
    return { status: 'approved' as const, ...(await startSession(req, reply, address)), address, user: user ? toUser(user) : null };
  });
}
