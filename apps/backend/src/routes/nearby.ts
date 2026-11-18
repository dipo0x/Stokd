/**
 * Nearby: people (and their open squads) around you who chose to be found.
 *
 * Privacy: locations are snapped to a ~500 m grid on the server before they are stored or compared,
 * so the exact spot never reaches the database and distances are coarse. Visibility is a row in
 * nearby_presence; turning it off deletes the row. Rows older than a few hours stop being listed.
 */
import { and, eq, gt, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { requireAuth } from '../auth/session.js';
import { db, schema } from '../db/client.js';
import { env } from '../env.js';
import { HttpError, parse } from '../http.js';
import { MARKET_CHAIN_ID } from '../market/sync.js';

const { users, nearbyPresence, squads, stocks } = schema;

const CELL = 0.005; // degrees, about 550 m
const FRESH_MS = 6 * 3600_000;
const snap = (v: number) => Math.round(v / CELL) * CELL;

const coords = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });
/** Query strings arrive as text, so the GET route coerces them. */
const queryCoords = z.object({ lat: z.coerce.number().min(-90).max(90), lng: z.coerce.number().min(-180).max(180) });

function meters(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

async function me(address: string) {
  const row = await db.query.users.findFirst({ where: eq(users.address, address) });
  if (!row?.handle) throw new HttpError(403, 'no_profile', 'Finish your profile first');
  return row;
}

export async function nearbyRoutes(app: FastifyInstance) {
  // Opt in (or refresh your spot).
  app.put('/v1/me/nearby', { preHandler: requireAuth, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const { lat, lng } = parse(coords, req.body);
    const user = await me(req.address);
    const cell = { lat: snap(lat), lng: snap(lng) };
    await db
      .insert(nearbyPresence)
      .values({ userId: user.id, ...cell })
      .onConflictDoUpdate({ target: nearbyPresence.userId, set: { ...cell, updatedAt: new Date() } });
    return { visible: true };
  });

  // Opt out: forget the spot entirely.
  app.delete('/v1/me/nearby', { preHandler: requireAuth }, async (req, reply) => {
    const user = await me(req.address);
    await db.delete(nearbyPresence).where(eq(nearbyPresence.userId, user.id));
    return reply.code(204).send();
  });

  // Limited so nobody can probe many points to narrow down where someone is.
  app.get('/v1/nearby', { preHandler: requireAuth, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const q = parse(queryCoords.extend({ radiusKm: z.coerce.number().min(1).max(100).default(25) }), req.query);
    const user = await me(req.address);
    const here = { lat: snap(q.lat), lng: snap(q.lng) };
    const radius = q.radiusKm * 1000;

    const rows = await db
      .select({ lat: nearbyPresence.lat, lng: nearbyPresence.lng, address: users.address, handle: users.handle, avatar: users.avatar })
      .from(nearbyPresence)
      .innerJoin(users, eq(users.id, nearbyPresence.userId))
      .where(gt(nearbyPresence.updatedAt, new Date(Date.now() - FRESH_MS)))
      .limit(500);

    const near = rows
      .filter((r) => r.address !== user.address && r.handle)
      .map((r) => ({ ...r, meters: Math.round(meters(here, r) / 100) * 100 }))
      .filter((r) => r.meters <= radius)
      .sort((a, b) => a.meters - b.meters)
      .slice(0, 30);
    if (near.length === 0) return { people: [] };

    const open = await db
      .select({ squad: squads, symbol: stocks.symbol })
      .from(squads)
      .leftJoin(stocks, and(eq(stocks.chainId, MARKET_CHAIN_ID), eq(stocks.address, squads.stock)))
      .where(
        and(
          eq(squads.chainId, env.SQUAD_CHAIN_ID),
          eq(squads.status, 'open'),
          gt(squads.deadline, new Date()),
          inArray(squads.creator, near.map((n) => n.address)),
        ),
      );

    return {
      people: near.map((n) => {
        const s = open.find((o) => o.squad.creator === n.address);
        return {
          handle: n.handle,
          avatar: n.avatar,
          meters: n.meters,
          squad: s
            ? {
                id: s.squad.squadId,
                stock: s.symbol ?? s.squad.stock,
                seatsLeft: s.squad.seats - s.squad.seatsTaken,
                seatPrice: s.squad.seatPrice,
              }
            : null,
        };
      }),
    };
  });
}
