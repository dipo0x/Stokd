import { sql } from 'drizzle-orm';

import { cachePing, closeCache, warm } from './cache.js';
import { db, sqlClient } from './db/client.js';
import { env } from './env.js';
import { scheduleAlerts } from './market/alerts.js';
import { scheduleRouteScan } from './market/routable.js';
import { scheduleStockSync } from './market/sync.js';
import { scheduleFlows } from './market/flows.js';
import { scheduleNasdaqSweep } from './market/nasdaq.js';
import { keepStockPagesWarm } from './market/pageWarm.js';
import { startReceipts } from './receipts/index.js';
import { buildStockList, STOCKS_KEY, STOCKS_TTL } from './routes/squads.js';
import { buildServer } from './server.js';
import { warmXStocks } from './xstocks/index.js';

const app = await buildServer();

// PINs are peppered with a key derived from JWT_SECRET until PIN_PEPPER is set, and then rotating JWT_SECRET
// would stop every PIN (auth/keys.ts).
if (env.NODE_ENV === 'production' && !env.PIN_PEPPER) {
  app.log.warn('PIN_PEPPER is not set: account PINs are tied to JWT_SECRET. Set it (openssl rand -hex 32) and keep it.');
}

/** Set on SIGTERM: readiness fails at once so no new traffic is routed here while in-flight requests finish. */
let draining = false;

const within = <T>(ms: number, p: Promise<T>) =>
  Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error('timed out')), ms).unref())]);

/** Liveness: the process is up and its event loop turns. Never touches a dependency, so a DB outage can't get us restarted in a loop. */
app.get('/livez', async () => ({ ok: true }));

/**
 * Readiness: can this instance serve traffic? Postgres must answer (critical). Redis is checked and
 * reported, but its being down does not fail readiness: the cache falls back to the source, and
 * failing every instance at once over an optional dependency would turn a degraded service into an outage.
 */
app.get('/readyz', async (_req, reply) => {
  if (draining) return reply.code(503).send({ ok: false, draining: true });
  const [database, redis] = await Promise.all([
    within(2_000, db.execute(sql`select 1`)).then(
      () => true,
      () => false,
    ),
    cachePing(),
  ]);
  const body = { ok: database, database, redis: redis === null ? 'off' : redis.ok ? 'ok' : 'down' };
  return reply.code(database ? 200 : 503).send(body);
});

const stopStockSync = scheduleStockSync(app.log);
const stopAlerts = scheduleAlerts(app.log);
// Underlying share prices (Nasdaq sweep), supply snapshots and mint/burn flows, kept current in the background.
const stopNasdaq = scheduleNasdaqSweep(app.log);
const stopFlows = scheduleFlows(app.log);

// Keep the stock list ready ahead of requests: once at startup, then a little faster than it
// goes stale, so nobody opening the app ever waits on the chain.
const warmStocks = () =>
  warm(STOCKS_KEY, STOCKS_TTL, buildStockList).catch((err) => app.log.warn({ err }, 'stock list warm-up failed'));
void warmStocks();
const warmTimer = setInterval(warmStocks, (STOCKS_TTL - 5) * 1000);
warmTimer.unref();
// Stocks not on Base (xStocks): the issuer's list and prices take a while to gather, so they're kept ready too.
const stopXStocks = warmXStocks();
// Which Coinbase tokens a router can really fill on Base: live $25 quotes from Velora and KyberSwap, every 10 minutes.
const stopRouteScan = scheduleRouteScan();
// Every stock's page, Base or not, kept in the cache so nobody waits on a first load.
const stopPageWarm = keepStockPagesWarm(app.log);
// Receipts on Base (EAS) for purchases delivered on Solana. Off unless EAS_ATTESTER_KEY and EAS_SCHEMA_UID are set.
const stopReceipts = startReceipts();

let exiting = false;
async function shutdown(reason: string, code: number) {
  if (exiting) return;
  exiting = true;
  draining = true;
  app.log.info({ reason }, 'shutting down: draining requests');
  // Hard stop if draining hangs (a stuck upstream, a long poll): exit before the platform's SIGKILL.
  setTimeout(() => {
    app.log.error({ timeoutMs: env.SHUTDOWN_TIMEOUT_MS }, 'shutdown timed out; exiting');
    process.exit(1);
  }, env.SHUTDOWN_TIMEOUT_MS).unref();

  stopStockSync();
  stopAlerts();
  stopNasdaq();
  stopFlows();
  stopPageWarm();
  stopXStocks();
  stopRouteScan();
  stopReceipts();
  clearInterval(warmTimer);
  try {
    // Stops accepting connections and waits for in-flight requests to finish.
    await app.close();
  } catch (err) {
    app.log.error({ err }, 'error while closing the server');
  }
  await Promise.allSettled([sqlClient.end({ timeout: 5 }), closeCache()]);
  app.log.info('stopped');
  process.exit(code);
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => void shutdown(signal, 0));
process.on('unhandledRejection', (err) => {
  app.log.fatal({ err }, 'unhandled rejection');
  void shutdown('unhandledRejection', 1);
});
process.on('uncaughtException', (err) => {
  // After this the process state can't be trusted: log, drain what we can, exit non-zero so Render restarts us.
  app.log.fatal({ err }, 'uncaught exception');
  void shutdown('uncaughtException', 1);
});

await app.listen({ port: env.PORT, host: env.HOST });
