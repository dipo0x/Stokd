import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { db, schema } from '../db/client.js';
import { HttpError, handleParam, parse } from '../http.js';
import { historyFor, portfolioNow, RANGES, recordSnapshot } from '../market/portfolioHistory.js';

/** Value and profit-and-loss over time, from the snapshots the worker records. Public, like the portfolio. */
export async function historyRoutes(app: FastifyInstance) {
  // Public, and each view writes a snapshot: cap it so nobody can hammer the table.
  app.get('/v1/users/:handle/portfolio/history', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
    const { handle } = parse(z.object({ handle: handleParam }), req.params);
    const { range } = parse(z.object({ range: z.enum(['24h', '7d', '30d', 'all']).default('24h') }), req.query);
    const user = await db.query.users.findFirst({ where: eq(schema.users.handle, handle) });
    if (!user) throw new HttpError(404, 'not_found', 'No user with that handle');

    // Opening a portfolio adds a point now, so the chart starts the first time it is looked at.
    const now = await portfolioNow(user.address).catch(() => null);
    if (now?.value != null) await recordSnapshot(user.id, now.value, now.invested).catch(() => {});

    return { range, points: await historyFor(user.id, range as keyof typeof RANGES) };
  });
}
