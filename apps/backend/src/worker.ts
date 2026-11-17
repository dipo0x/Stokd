/**
 * Background process: chain indexer plus timed jobs.
 * Runs separately from the API so a slow RPC never blocks requests.
 */
import pino from 'pino';

import { closeCache } from './cache.js';
import { sqlClient } from './db/client.js';
import { env } from './env.js';
import { notifyBoostUnlocks } from './indexer/boostUnlocks.js';
import { sendWeeklyDigests } from './email/digest.js';
import { runIndexer } from './indexer/indexer.js';
import { snapshotAll } from './market/portfolioHistory.js';

const log = pino({ level: env.LOG_LEVEL, base: { proc: 'worker' } });
const controller = new AbortController();

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => controller.abort());
}

const unlockTimer = setInterval(() => {
  notifyBoostUnlocks(log).catch((err) => log.error({ err }, 'boost unlock job failed'));
}, 60_000);

const snapshotTimer = setInterval(() => {
  snapshotAll(log).catch((err) => log.error({ err }, 'portfolio snapshots failed'));
}, 30 * 60_000);
const digestTimer = setInterval(() => {
  sendWeeklyDigests(log).catch((err) => log.error({ err }, 'weekly digest failed'));
}, 60 * 60_000);
setTimeout(() => snapshotAll(log).catch(() => {}), 20_000);

await runIndexer(log, controller.signal);

// With no contracts configured the indexer returns at once; keep the timed jobs alive.
if (!controller.signal.aborted) {
  await new Promise<void>((resolve) => controller.signal.addEventListener('abort', () => resolve(), { once: true }));
}

clearInterval(unlockTimer);
clearInterval(snapshotTimer);
clearInterval(digestTimer);
await Promise.all([sqlClient.end(), closeCache()]);
log.info('worker stopped');
