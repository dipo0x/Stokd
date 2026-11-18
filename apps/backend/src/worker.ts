/**
 * Background process: chain indexer plus timed jobs.
 * Runs separately from the API so a slow RPC never blocks requests.
 *
 * Shutdown (SIGTERM from Railway on a deploy, or SIGINT): stop starting jobs, let the indexer finish
 * the batch it is in (it only checks for shutdown between batches), wait for running jobs, close the
 * database and Redis, exit. If that takes longer than SHUTDOWN_TIMEOUT_MS, exit anyway: everything is
 * safe to redo (the indexer resumes from its committed cursor; jobs are idempotent).
 */
import { closeCache } from './cache.js';
import { sqlClient } from './db/client.js';
import { env, log as rootLog } from './env.js';
import { notifyBoostUnlocks } from './indexer/boostUnlocks.js';
import { sendWeeklyDigests } from './email/digest.js';
import { runIndexer } from './indexer/indexer.js';
import { snapshotAll } from './market/portfolioHistory.js';
import { checkReceipts, retryPushes } from './push/expo.js';

const log = rootLog.child({ proc: 'worker' });
const controller = new AbortController();

let exiting = false;
function shutdown(reason: string, code = 0) {
  if (exiting) return;
  exiting = true;
  log.info({ reason }, 'worker shutting down');
  controller.abort();
  setTimeout(() => {
    log.error({ timeoutMs: env.SHUTDOWN_TIMEOUT_MS }, 'shutdown timed out; exiting');
    process.exit(1);
  }, env.SHUTDOWN_TIMEOUT_MS).unref();
  if (code !== 0) process.exitCode = code;
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => shutdown(signal));
process.on('unhandledRejection', (err) => {
  log.fatal({ err }, 'unhandled rejection');
  shutdown('unhandledRejection', 1);
});
process.on('uncaughtException', (err) => {
  // State may be corrupt after this: log, try to close cleanly, and let the platform restart us.
  log.fatal({ err }, 'uncaught exception');
  shutdown('uncaughtException', 1);
});

/** Jobs never overlap with themselves, and shutdown waits for the ones running. */
const running = new Set<Promise<unknown>>();
function every(name: string, ms: number, job: () => Promise<unknown>, firstInMs = ms) {
  let busy = false;
  const run = () => {
    if (busy || controller.signal.aborted) return;
    busy = true;
    const p = job()
      .catch((err) => log.error({ err, job: name }, 'job failed'))
      .finally(() => {
        busy = false;
        running.delete(p);
      });
    running.add(p);
  };
  const first = setTimeout(run, firstInMs);
  const timer = setInterval(run, ms);
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
}

const stops = [
  every('boost-unlocks', 60_000, () => notifyBoostUnlocks(log)),
  // Also run on every indexer pass; this covers pushes from the API (alerts, chat) while the indexer is idle.
  every('push-retry', 60_000, () => retryPushes()),
  // Expo's second stage: receipts are ready ~15 min after a send; prunes uninstalled devices' tokens.
  every('push-receipts', 5 * 60_000, () => checkReceipts(), 60_000),
  every('portfolio-snapshots', 30 * 60_000, () => snapshotAll(log), 20_000),
  every('weekly-digest', 60 * 60_000, () => sendWeeklyDigests(log)),
];

await runIndexer(log, controller.signal);

// With no contracts configured the indexer returns at once; keep the timed jobs alive.
if (!controller.signal.aborted) {
  await new Promise<void>((resolve) => controller.signal.addEventListener('abort', () => resolve(), { once: true }));
}

for (const stop of stops) stop();
await Promise.allSettled([...running]);
await Promise.allSettled([sqlClient.end({ timeout: 5 }), closeCache()]);
log.info('worker stopped');
process.exit(process.exitCode ?? 0);
