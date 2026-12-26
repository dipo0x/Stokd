import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import { sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyRequest } from 'fastify';
import { Redis } from 'ioredis';

import { db } from './db/client.js';
import { env } from './env.js';
import { HttpError } from './http.js';
import { accountRoutes } from './routes/account.js';
import { activityRoutes } from './routes/activity.js';
import { adminRoutes } from './routes/admin.js';
import { allowanceRoutes } from './routes/allowances.js';
import { askRoutes } from './routes/ask.js';
import { authRoutes } from './routes/auth.js';
import { sessionRoutes } from './routes/sessions.js';
import { securityRoutes } from './routes/security.js';
import { cspReportRoutes } from './routes/cspReport.js';
import { pairingRoutes } from './routes/pairing.js';
import { passkeyRoutes } from './routes/passkey.js';
import { emailAuthRoutes } from './routes/emailAuth.js';
import { marketRoutes } from './routes/market.js';
import { mcpRoutes } from './routes/mcp.js';
import { agentRoutes } from './routes/agents.js';
import { nearbyRoutes } from './routes/nearby.js';
import { stockExtraRoutes } from './routes/stockExtras.js';
import { emailRoutes } from './routes/email.js';
import { paymasterRoutes } from './routes/paymaster.js';
import { webhookRoutes } from './routes/webhooks.js';
import { positionRoutes } from './routes/positions.js';
import { squadRoutes } from './routes/squads.js';
import { squadChatRoutes } from './routes/squadChat.js';
import { failSafeStore } from './rateLimitStore.js';
import { healthRoutes } from './routes/health.js';
import { rootRoutes } from './routes/root.js';
import { historyRoutes } from './routes/history.js';
import { calendarRoutes } from './routes/calendar.js';
import { xstockRoutes } from './routes/xstocks.js';
import { equivalentRoutes } from './routes/equivalents.js';
import { onrampRoutes } from './routes/onramp.js';
import { statementRoutes } from './routes/statement.js';
import { tradeRoutes } from './routes/trade.js';
import { userRoutes } from './routes/users.js';
import { residenceRoutes } from './routes/residence.js';
import { clientIp } from './clientIp.js';
import { scrubbing } from './logScrub.js';

const TRUST_PROXY_HOPS = env.TRUST_PROXY_HOPS;

export async function buildServer() {
  const app = Fastify({
    logger: {
      level: env.LOG_LEVEL,
      // Credentials never reach the logs: request auth headers and cookies, the cookies a response sets, and any
      // token in a logged object (body fields, error details).
      redact: {
        paths: [
          'req.headers.authorization',
          'req.headers.cookie',
          'req.headers["x-api-key"]',
          'res.headers["set-cookie"]',
          '*.headers.authorization',
          '*.headers.cookie',
          '*.headers["set-cookie"]',
          '*.token',
          '*.accessToken',
          '*.refreshToken',
          '*.refresh_token',
          '*.code',
        ],
        censor: '[redacted]',
      },
      // Secrets inside text too (an RPC error quoting a keyed URL): logScrub.ts.
      formatters: scrubbing.formatters,
      serializers: {
        err: scrubbing.serializers.err,
        // Fastify's default request fields, with the value of any `t` query parameter hidden: the
        // unsubscribe and account-deletion links carry their signed token there.
        req: (req: { method: string; url: string; host?: string; ip?: string; socket?: { remotePort?: number } }) => ({
          method: req.method,
          url: req.url.replace(/([?&]t=)[^&#]*/g, '$1[redacted]'),
          host: req.host,
          remoteAddress: req.ip,
          // What rate limits and the geo check use; differs from remoteAddress only when CLIENT_IP_HEADER is set.
          clientIp: env.CLIENT_IP_HEADER ? clientIp(req as unknown as FastifyRequest) : undefined,
          remotePort: req.socket?.remotePort,
        }),
      },
    },
    // A request id on every log line and response, so one request can be followed across the logs. A caller's id
    // is kept only if it looks like one; otherwise a fresh UUID.
    requestIdHeader: 'x-request-id',
    requestIdLogLabel: 'reqId',
    genReqId: (req) => {
      const given = req.headers['x-request-id'];
      return typeof given === 'string' && /^[A-Za-z0-9._-]{8,64}$/.test(given) ? given : randomUUID();
    },
    // Trust only the hops in front of us (Render's edge: one). `true` would take the left-most
    // X-Forwarded-For entry, which the caller writes, so anyone could pick their own IP and walk
    // around every per-IP rate limit.
    trustProxy: (_address: string, hop: number) => hop < TRUST_PROXY_HOPS,
    // Nothing Stokd accepts is large (the biggest is an MCP call or a signed spend permission).
    bodyLimit: 128 * 1024,
  });

  // The website signs in with HttpOnly cookies (auth/cookies.ts), so credentials are on, for the exact origins
  // in CORS_ORIGINS only (env.ts refuses wildcards). Writes riding on those cookies also pass the CSRF check in
  // requireAuth. @fastify/cors only allows GET, HEAD and POST unless told otherwise, which made the browser refuse
  // every PUT and DELETE before it was sent (profile, country of residence, push and PIN settings on the website).
  await app.register(cors, {
    origin: env.CORS_ORIGINS,
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['content-type', 'authorization', 'x-stokd-client', 'x-request-id'],
  });

  // Shared counters when Redis is set, so limits hold across instances and restarts. If Redis errors or is
  // slow, the request is counted in this process's memory instead (rateLimitStore.ts): limits never switch off.
  const limitRedis = env.REDIS_URL
    ? new Redis(env.REDIS_URL, {
        enableOfflineQueue: false,
        maxRetriesPerRequest: 1,
        connectTimeout: 5_000,
        // A Redis that is up but stuck must not hang every limited request: fall back to memory after 1s.
        commandTimeout: 1_000,
        // Probe an idle connection, so one the network dropped silently is noticed and replaced.
        keepAlive: 10_000,
        retryStrategy: (times) => Math.min(5_000, 100 * 2 ** Math.min(times, 6)) * (0.5 + Math.random() / 2),
      })
    : null;
  limitRedis?.on('error', () => {});
  app.addHook('onClose', async () => {
    limitRedis?.disconnect();
  });

  // Every route is limited, counted per client IP: sensitive routes set their own tighter limit with
  // `config: { rateLimit: { max, timeWindow } }`, and the rest get a generous backstop, so no endpoint can be
  // hammered without bound (scraping, brute force through a route someone forgot to limit, cheap floods).
  await app.register(rateLimit, {
    global: true,
    max: 1000,
    timeWindow: '1 minute',
    keyGenerator: clientIp,
    store: failSafeStore(limitRedis, `stokd:rl:${env.SQUAD_CHAIN_ID}:`),
    errorResponseBuilder: (_req, ctx) => ({
      statusCode: 429,
      error: 'rate_limited',
      message: `Too many tries. Wait ${Math.max(1, Math.ceil(ctx.ttl / 1000))} seconds and try again.`,
    }),
  });

  app.addHook('onSend', async (req, reply) => {
    reply.header('x-request-id', req.id);
    reply.header('x-content-type-options', 'nosniff');
    reply.header('x-frame-options', 'DENY');
    reply.header('referrer-policy', 'no-referrer');
    // Browsers that have reached the API over TLS once never try plain http again (two years). Sent on every
    // response: a browser ignores it over plain http (local development), so it's harmless there.
    reply.header('strict-transport-security', 'max-age=63072000; includeSubDomains');
    // Says nothing useful to a client and tells an attacker what runs here.
    reply.removeHeader('x-powered-by');
    // Sign-in, refresh and sign-out answers carry tokens or set cookies: no browser or proxy may keep a copy.
    const path = req.url.split('?')[0] ?? '';
    if (path.startsWith('/auth/') || path.startsWith('/v1/auth/') || reply.hasHeader('set-cookie')) {
      reply.header('cache-control', 'no-store');
    } else if (!reply.hasHeader('cache-control') && (req.headers.authorization || req.headers.cookie?.includes('stokd_'))) {
      // Anything answered for a signed-in person (profile, positions, statements) is theirs alone: no shared cache
      // (Cloudflare, a proxy) may keep it and hand it to the next caller of the same URL.
      reply.header('cache-control', 'private, no-store');
    }
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof HttpError) {
      return reply.code(err.status).send({ error: err.code, message: err.message, details: err.details });
    }
    const { statusCode, message } = err as { statusCode?: number; message?: string };
    if (statusCode && statusCode < 500) {
      // A framework error's message can quote the request (a JSON parse error shows part of the body, which may
      // hold a token). In production the client gets a fixed message; the detail stays in the log.
      // Rate limits (errorResponseBuilder above) keep their own code and "wait N seconds" message.
      if (statusCode === 429) return reply.code(429).send({ error: 'rate_limited', message });
      if (env.NODE_ENV === 'production') {
        req.log.info({ err: { code: (err as { code?: string }).code, statusCode } }, 'rejected request');
        return reply.code(statusCode).send({ error: 'bad_request', message: 'The request could not be processed' });
      }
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
  await app.register(sessionRoutes);
  await app.register(securityRoutes);
  await app.register(cspReportRoutes);
  await app.register(passkeyRoutes);
  await app.register(pairingRoutes);
  await app.register(emailAuthRoutes);
  await app.register(userRoutes);
  await app.register(residenceRoutes);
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
  await app.register(calendarRoutes);
  await app.register(xstockRoutes);
  await app.register(equivalentRoutes);
  await app.register(activityRoutes);
  await app.register(statementRoutes);
  await app.register(accountRoutes);
  await app.register(paymasterRoutes);
  await app.register(webhookRoutes);
  await app.register(positionRoutes);
  await app.register(emailRoutes);
  await app.register(healthRoutes);
  await app.register(rootRoutes);
  await app.register(agentRoutes);
  await app.register(mcpRoutes);
  await app.register(adminRoutes);

  return app;
}
