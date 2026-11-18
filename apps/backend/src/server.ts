import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import { sql } from 'drizzle-orm';
import Fastify from 'fastify';

import { db } from './db/client.js';
import { env } from './env.js';
import { HttpError } from './http.js';
import { accountRoutes } from './routes/account.js';
import { activityRoutes } from './routes/activity.js';
import { allowanceRoutes } from './routes/allowances.js';
import { askRoutes } from './routes/ask.js';
import { authRoutes } from './routes/auth.js';
import { passkeyRoutes } from './routes/passkey.js';
import { emailAuthRoutes } from './routes/emailAuth.js';
import { marketRoutes } from './routes/market.js';
import { mcpRoutes } from './routes/mcp.js';
import { agentRoutes } from './routes/agents.js';
import { nearbyRoutes } from './routes/nearby.js';
import { stockExtraRoutes } from './routes/stockExtras.js';
import { emailRoutes } from './routes/email.js';
import { paymasterRoutes } from './routes/paymaster.js';
import { squadRoutes } from './routes/squads.js';
import { squadChatRoutes } from './routes/squadChat.js';
import { healthRoutes } from './routes/health.js';
import { historyRoutes } from './routes/history.js';
import { onrampRoutes } from './routes/onramp.js';
import { statementRoutes } from './routes/statement.js';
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
  // Off by default; sensitive routes opt in with `config: { rateLimit: { max, timeWindow } }`. Counted per client IP
  // (trustProxy is on, so that is the real caller behind Railway).
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: (_req, ctx) => ({
      statusCode: 429,
      error: 'rate_limited',
      message: `Too many tries. Wait ${Math.max(1, Math.ceil(ctx.ttl / 1000))} seconds and try again.`,
    }),
  });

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
  await app.register(passkeyRoutes);
  await app.register(emailAuthRoutes);
  await app.register(userRoutes);
  await app.register(squadRoutes);
  await app.register(squadChatRoutes);
  await app.register(allowanceRoutes);
  await app.register(marketRoutes);
  await app.register(stockExtraRoutes);
  await app.register(nearbyRoutes);
  await app.register(tradeRoutes);
  await app.register(askRoutes);
  await app.register(onrampRoutes);
  await app.register(historyRoutes);
  await app.register(activityRoutes);
  await app.register(statementRoutes);
  await app.register(accountRoutes);
  await app.register(paymasterRoutes);
  await app.register(emailRoutes);
  await app.register(healthRoutes);
  await app.register(agentRoutes);
  await app.register(mcpRoutes);

  return app;
}
