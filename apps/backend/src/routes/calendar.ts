import { eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { requireAuth } from '../auth/session.js';
import { db, schema } from '../db/client.js';
import { HttpError, parse } from '../http.js';

/** A real IANA zone ("Africa/Lagos"), checked by the runtime so nothing else reaches the SQL. */
const zone = z
  .string()
  .max(64)
  .refine((tz) => {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, 'Unknown time zone');

type Close = { day: string; value: number; invested: number };

/**
 * Profit and loss by day, for the Calendar page. Each day's close is the last portfolio snapshot taken that
 * day in the viewer's time zone (the worker takes one every half hour). A day's P&L is the change in value
 * minus the money put in that day, so buying more doesn't show as a gain. Days with no snapshot are left
 * out rather than guessed.
 */
export async function calendarRoutes(app: FastifyInstance) {
  app.register(async (authed) => {
    authed.addHook('preHandler', requireAuth);

    authed.get('/v1/me/calendar', async (req) => {
      const q = parse(
        z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), tz: zone.default('UTC') }),
        req.query,
      );
      const user = await db.query.users.findFirst({ where: eq(schema.users.address, req.address), columns: { id: true } });
      if (!user) throw new HttpError(404, 'no_profile', 'Create a profile first');

      const [y, m] = q.month.split('-').map(Number) as [number, number];
      const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;

      // Last snapshot of each local day up to the end of the month, newest first. 40 rows covers the month
      // plus the close before it, which the first day's P&L is measured from.
      const rows = (await db.execute(sql`
        select distinct on (day) to_char((at at time zone ${q.tz})::date, 'YYYY-MM-DD') as day, value::text as value, invested::text as invested
        from ${schema.portfolioSnapshots}
        where user_id = ${user.id} and (at at time zone ${q.tz})::date < ${next}::date
        order by day desc, at desc
        limit 40
      `)) as unknown as { day: string; value: string; invested: string }[];

      const closes: Close[] = rows
        .map((r) => ({ day: r.day, value: Number(r.value) / 1e6, invested: Number(r.invested) / 1e6 }))
        .reverse();

      const days = [];
      for (let i = 0; i < closes.length; i++) {
        const c = closes[i]!;
        if (!c.day.startsWith(q.month)) continue;
        const prev = closes[i - 1];
        // The first close ever has nothing before it: P&L is what it's worth against what went in.
        const base = prev ? prev.value + (c.invested - prev.invested) : c.invested;
        const pnl = c.value - base;
        days.push({ date: c.day, close: c.value, invested: c.invested, pnl, pnlPct: base > 0 ? (pnl / base) * 100 : null });
      }

      const monthPnl = days.reduce((s, d) => s + d.pnl, 0);
      const last = closes[closes.length - 1];
      return { month: q.month, tz: q.tz, days, monthPnl, lastClose: last ? { date: last.day, value: last.value } : null };
    });
  });
}
