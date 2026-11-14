import { closeCache } from './cache.js';
import { sqlClient } from './db/client.js';
import { env } from './env.js';
import { scheduleStockSync } from './market/sync.js';
import { buildServer } from './server.js';

const app = await buildServer();
const stopStockSync = scheduleStockSync(app.log);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    stopStockSync();
    await app.close();
    await Promise.all([sqlClient.end(), closeCache()]);
    process.exit(0);
  });
}

await app.listen({ port: env.PORT, host: env.HOST });
