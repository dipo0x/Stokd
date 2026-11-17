import cors from '@fastify/cors';
import { sql } from 'drizzle-orm';
import Fastify from 'fastify';

import { db } from './db/client.js';
import { env } from './env.js';
import { HttpError } from './http.js';
import { authRoutes } from './routes/auth.js';
import { marketRoutes } from './routes/market.js';
import { nearbyRoutes } from './routes/nearby.js';
import { stockExtraRoutes } from './routes/stockExtras.js';
import { emailRoutes } from './routes/email.js';
import { paymasterRoutes } from './routes/paymaster.js';
import { squadRoutes } from './routes/squads.js';
import { historyRoutes } from './routes/history.js';
import { onrampRoutes } from './routes/onramp.js';
import { tradeRoutes } from './routes/trade.js';
import { userRoutes } from './routes/users.js';

export async function buildServer() {
  const app = Fastify({
    logger: {
      level: env.LOG_LEVEL,
      redact: ['req.headers.authorization'],
    },
    trustProxy: true,
  });

  await app.register(cors, { origin: env.CORS_ORIGINS, credentials: false });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof HttpError) {
      return reply.code(err.status).send({ error: err.code, message: err.message, details: err.details });
    }
    const { statusCode, message } = err as { statusCode?: number; message?: string };
    if (statusCode && statusCode < 500) {
      return reply.code(statusCode).send({ error: 'bad_request', message });
    }
    req.log.error({ err }, 'unhandled error');
    return reply.code(500).send({ error: 'internal', message: 'Something went wrong' });
  });

  app.get('/health', async (_req, reply) => {
    try {
      await db.execute(sql`select 1`);
      return { ok: true, chainId: env.CHAIN_ID };
    } catch {
      return reply.code(503).send({ ok: false });
    }
  });

  await app.register(authRoutes);
  await app.register(userRoutes);
  await app.register(squadRoutes);
  await app.register(marketRoutes);
  await app.register(stockExtraRoutes);
  await app.register(nearbyRoutes);
  await app.register(tradeRoutes);
  await app.register(onrampRoutes);
  await app.register(historyRoutes);
  await app.register(paymasterRoutes);
  await app.register(emailRoutes);

  return app;
}
