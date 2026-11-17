/** Weekly digest: runs hourly from the worker, acts once a week (Monday 15:00 UTC), deduped per ISO week. */
import { and, desc, eq, inArray, isNotNull, lte } from 'drizzle-orm';
import type { Logger } from 'pino';

import { db, schema } from '../db/client.js';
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

  for (const u of people) {
    try {
      const [latest] = await db.select().from(schema.portfolioSnapshots).where(eq(schema.portfolioSnapshots.userId, u.id)).orderBy(desc(schema.portfolioSnapshots.at)).limit(1);
      if (!latest) continue; // nothing real to report
      const [before] = await db
        .select()
        .from(schema.portfolioSnapshots)
        .where(and(eq(schema.portfolioSnapshots.userId, u.id), lte(schema.portfolioSnapshots.at, weekAgo)))
        .orderBy(desc(schema.portfolioSnapshots.at))
        .limit(1);
      const v = Number(latest.value);
      const b = before ? Number(before.value) : 0;
      const changePct = before && b > 0 ? ((v - b) / b) * 100 : null;

      const mine = await db.select({ squadId: schema.seats.squadId, chainId: schema.seats.chainId }).from(schema.seats).where(eq(schema.seats.member, u.address));
      const open = mine.length
        ? await db
            .select()
            .from(schema.squads)
            .where(and(eq(schema.squads.status, 'open'), inArray(schema.squads.squadId, mine.map((m) => m.squadId))))
        : [];
      const symbols = new Map(
        (await db.select({ address: schema.stocks.address, symbol: schema.stocks.symbol }).from(schema.stocks)).map((s) => [s.address, s.symbol]),
      );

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
