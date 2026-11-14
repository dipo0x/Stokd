import { closeCache, warm } from './cache.js';
import { sqlClient } from './db/client.js';
import { env } from './env.js';
import { scheduleAlerts } from './market/alerts.js';
import { scheduleStockSync } from './market/sync.js';
import { buildStockList, STOCKS_KEY, STOCKS_TTL } from './routes/squads.js';
import { buildServer } from './server.js';

const app = await buildServer();
const stopStockSync = scheduleStockSync(app.log);
const stopAlerts = scheduleAlerts(app.log);

// Keep the stock list ready ahead of requests: once at startup, then a little faster than it
// goes stale, so nobody opening the app ever waits on the chain.
const warmStocks = () =>
  warm(STOCKS_KEY, STOCKS_TTL, buildStockList).catch((err) => app.log.warn({ err }, 'stock list warm-up failed'));
void warmStocks();
const warmTimer = setInterval(warmStocks, (STOCKS_TTL - 5) * 1000);
warmTimer.unref();

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    stopStockSync();
    stopAlerts();
    await app.close();
    await Promise.all([sqlClient.end(), closeCache()]);
    process.exit(0);
  });
}

await app.listen({ port: env.PORT, host: env.HOST });
