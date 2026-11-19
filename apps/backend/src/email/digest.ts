/** Weekly digest: runs hourly from the worker, acts once a week (Monday 15:00 UTC), deduped per ISO week. */
import { and, desc, eq, inArray, isNotNull, lte } from 'drizzle-orm';
import type { Logger } from 'pino';

import { db, schema } from '../db/client.js';
import { env } from '../env.js';
import { emailEnabled, emailUsers } from './send.js';
import { weeklyDigest } from './templates.js';

function isoWeek(d: Date) {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  const y = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return `${t.getUTCFullYear()}-W${Math.ceil(((+t - +y) / 864e5 + 1) / 7)}`;
}

export async function sendWeeklyDigests(log: Logger, now = new Date(), force = false) {
  if (!emailEnabled) return;
  if (!force && !(now.getUTCDay() === 1 && now.getUTCHours() === 15)) return;

  const people = await db.query.users.findMany({
    columns: { id: true, address: true },
    where: and(isNotNull(schema.users.email), eq(schema.users.emailOptIn, true)),
  });
  const weekAgo = new Date(now.getTime() - 7 * 864e5);
  let sent = 0;
  if (people.length === 0) return;
  const ids = people.map((u) => u.id);
  const snaps = schema.portfolioSnapshots;

  // Loaded once for everyone: each person's newest snapshot, their newest one from a week or more ago
  // (DISTINCT ON user_id), and the stock symbols.
  const [latestRows, beforeRows, stockRows] = await Promise.all([
    db
      .selectDistinctOn([snaps.userId])
      .from(snaps)
      .where(inArray(snaps.userId, ids))
      .orderBy(snaps.userId, desc(snaps.at)),
    db
      .selectDistinctOn([snaps.userId])
      .from(snaps)
      .where(and(inArray(snaps.userId, ids), lte(snaps.at, weekAgo)))
      .orderBy(snaps.userId, desc(snaps.at)),
    db.select({ address: schema.stocks.address, symbol: schema.stocks.symbol }).from(schema.stocks),
  ]);
  const latestBy = new Map(latestRows.map((r) => [r.userId, r]));
  const beforeBy = new Map(beforeRows.map((r) => [r.userId, r]));
  const symbols = new Map(stockRows.map((s) => [s.address, s.symbol]));

  for (const u of people) {
    try {
      const latest = latestBy.get(u.id);
      if (!latest) continue; // nothing real to report
      const before = beforeBy.get(u.id);
      const v = Number(latest.value);
      const b = before ? Number(before.value) : 0;
      const changePct = before && b > 0 ? ((v - b) / b) * 100 : null;

      const mine = await db
        .select({ squadId: schema.seats.squadId })
        .from(schema.seats)
        .where(and(eq(schema.seats.chainId, env.SQUAD_CHAIN_ID), eq(schema.seats.member, u.address)));
      const open = mine.length
        ? await db
            .select()
            .from(schema.squads)
            .where(
              and(
                eq(schema.squads.chainId, env.SQUAD_CHAIN_ID),
                eq(schema.squads.status, 'open'),
                inArray(schema.squads.squadId, mine.map((m) => m.squadId)),
              ),
            )
        : [];

      sent += await emailUsers(`digest:${isoWeek(now)}`, [u.id], (ctx) =>
        weeklyDigest(ctx, {
          value: latest.value,
          changePct,
          openSquads: open.map((s) => ({ squadId: s.squadId, symbol: (symbols.get(s.stock) ?? 'Stock').replace(/c$/, ''), seatsTaken: s.seatsTaken, seats: s.seats })),
        }),
      );
    } catch (err) {
      log.warn({ err, user: u.id }, 'digest failed for user');
    }
  }
  log.info({ sent }, 'weekly digests');
}
