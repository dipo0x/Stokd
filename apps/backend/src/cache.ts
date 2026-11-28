/**
 * Cache for answers that are the same for everyone: the stock list, prices, charts, company facts,
 * squads. Lives in Redis when REDIS_URL is set, so every API instance and the worker share it and it
 * survives deploys; otherwise in this process's memory. Redis being down never fails a request: the
 * answer is worked out from the source instead, and simply isn't kept.
 */
import { Redis } from 'ioredis';

import { env, log as rootLog } from './env.js';

const log = rootLog.child({ mod: 'cache' });

/**
 * Bump when a cached shape changes, so a deploy never reads the old one. The chain is in it so staging (Base Sepolia)
 * and production (Base mainnet) can share one Redis without ever reading each other's answers.
 */
// Local runs share the Redis but never the production keys.
const PREFIX = `stokd:v2:${env.NODE_ENV === 'production' ? '' : 'dev:'}${env.SQUAD_CHAIN_ID}:`;
const MISS = Symbol('miss');

const redis = env.REDIS_URL
  ? new Redis(env.REDIS_URL, {
      // Fail fast while disconnected rather than queueing: the source is always a fallback.
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      connectTimeout: env.NODE_ENV === 'production' ? 2_000 : 8_000,
      // A Redis that is up but stuck must not hang requests either: give up on a command after 1s in production.
      // Local runs reach a far-away Redis (400ms+ a command), so they get longer before it counts as stuck.
      commandTimeout: env.NODE_ENV === 'production' ? 1_000 : 4_000,
      // Reconnect forever, backing off to at most 5s apart with jitter, so a Redis outage is not hammered.
      retryStrategy: (times) => Math.min(5_000, 100 * 2 ** Math.min(times, 6)) * (0.5 + Math.random() / 2),
    })
  : null;

let healthy = true;
redis?.on('error', (err) => {
  if (healthy) log.warn({ err: err.message }, 'Redis unavailable, serving from source');
  healthy = false;
});
redis?.on('ready', () => {
  if (!healthy) log.info('Redis back');
  healthy = true;
});

/**
 * Whether Redis can be used right now. While it's down or reconnecting, answers are kept in this process's
 * memory instead, exactly as if no Redis were set: a broken Redis must slow nothing down.
 */
const redisUp = () => redis !== null && redis.status === 'ready';

type Entry<T> = { v: T; at: number };

const memory = new Map<string, { until: number; raw: string }>();
const pending = new Map<string, Promise<unknown>>();

/** Without Redis (or while it's down) the in-memory cache is the store: bound it so per-pair / per-feed keys can't grow without end. */
const MEMORY_MAX = 5_000;
setInterval(() => {
  const now = Date.now();
  for (const [key, hit] of memory) if (hit.until <= now) memory.delete(key);
}, 60_000).unref();

/** A source that never answers must not leave every caller of that key waiting on it forever. */
const LOAD_TIMEOUT_MS = 30_000;

async function read<T>(key: string): Promise<Entry<T> | typeof MISS> {
  let raw: string | null = null;
  if (redis && redisUp()) {
    raw = await redis.get(PREFIX + key).catch(() => null);
  } else {
    const hit = memory.get(key);
    if (hit && hit.until > Date.now()) raw = hit.raw;
    else memory.delete(key);
  }
  if (raw === null) return MISS;
  // Wrapped, so a cached null is still a hit. A corrupt entry is a miss, not a failed request.
  try {
    return JSON.parse(raw) as Entry<T>;
  } catch {
    return MISS;
  }
}

/** How long an answer is kept for serving after it goes stale: long, so nobody waits on a refresh. */
const keepFor = (ttl: number) => Math.max(ttl * 20, 3600);

async function write(key: string, value: unknown, ttl: number) {
  const raw = JSON.stringify({ v: value, at: Date.now() } satisfies Entry<unknown>);
  const seconds = keepFor(ttl);
  if (redis && redisUp()) {
    await redis.set(PREFIX + key, raw, 'EX', seconds).catch(() => {});
    return;
  }
  memory.delete(key); // re-insert at the end, so the oldest-written key is the first evicted
  memory.set(key, { until: Date.now() + seconds * 1000, raw });
  if (memory.size > MEMORY_MAX) memory.delete(memory.keys().next().value!);
}

/**
 * Cross-instance single flight for background refreshes: only the API instance (or worker) that wins
 * this short lock recomputes a stale key; the rest keep serving the stale answer. Without Redis there
 * is one process, and `pending` already does this.
 */
async function claimRefresh(key: string, ttl: number): Promise<boolean> {
  if (!redis || !redisUp()) return true;
  const ms = Math.min(Math.max(ttl * 1000, 2_000), LOAD_TIMEOUT_MS);
  const ok = await redis.set(`${PREFIX}lock:${key}`, '1', 'PX', ms, 'NX').catch(() => 'OK');
  return ok === 'OK';
}

function withTimeout<T>(promise: Promise<T>, key: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`cache load for ${key} timed out`)), LOAD_TIMEOUT_MS);
    timer.unref();
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** Works `load` out once at a time per key and stores the answer. Errors are passed on, not kept. */
function refresh<T>(key: string, ttl: number | ((value: T) => number), load: () => Promise<T>): Promise<T> {
  const running = pending.get(key);
  if (running) return running as Promise<T>;
  const promise = withTimeout(Promise.resolve().then(load), key)
    .then(async (value) => {
      const seconds = typeof ttl === 'function' ? ttl(value) : ttl;
      if (seconds > 0) await write(key, value, seconds);
      return value;
    })
    .finally(() => {
      pending.delete(key);
      // Done: release the refresh lock so a `forget` right after is acted on at once, not after the lock expires.
      redis?.del(`${PREFIX}lock:${key}`).catch(() => {});
    });
  pending.set(key, promise);
  return promise;
}

/**
 * `load`'s answer for `key`, fresh for `ttl` seconds. Once older than that it is still served at
 * once while a refresh runs in the background, so only the very first request ever (an empty
 * cache) waits for the source. Callers in this process asking at once share one `load`.
 */
export async function shared<T>(key: string, ttl: number | ((value: T) => number), load: () => Promise<T>): Promise<T> {
  const hit = await read<T>(key);
  if (hit === MISS) return refresh(key, ttl, load);

  const seconds = typeof ttl === 'function' ? ttl(hit.v) : ttl;
  if (Date.now() - hit.at > seconds * 1000 && !pending.has(key)) {
    void claimRefresh(key, seconds).then((mine) => {
      if (mine) refresh(key, ttl, load).catch((err) => log.debug({ err, key }, 'background refresh failed'));
    });
  }
  return hit.v;
}

/**
 * Strict cache for answers that must never be served stale (security decisions such as a session
 * cutoff): a hit older than `ttl` seconds is not used, the source is asked instead. A Redis error is a
 * miss (the source answers); an error from `load` is passed on, never replaced by a cached answer.
 * Pair with `drop` when the source changes.
 */
export async function fresh<T>(key: string, ttl: number, load: () => Promise<T>): Promise<T> {
  const hit = await read<T>(key);
  if (hit !== MISS && Date.now() - hit.at <= ttl * 1000) return hit.v;
  const value = await load();
  const raw = JSON.stringify({ v: value, at: Date.now() } satisfies Entry<unknown>);
  if (redis && redisUp()) {
    await redis.set(PREFIX + key, raw, 'EX', Math.max(1, Math.ceil(ttl))).catch(() => {});
  } else {
    memory.delete(key);
    memory.set(key, { until: Date.now() + ttl * 1000, raw });
    if (memory.size > MEMORY_MAX) memory.delete(memory.keys().next().value!);
  }
  return value;
}

/** Deletes `key` everywhere at once, so the next `fresh` read goes to the source. Never throws. */
export async function drop(key: string): Promise<void> {
  memory.delete(key);
  await redis?.del(PREFIX + key).catch(() => {});
}

/** Recomputes `key` now and stores it, for jobs that keep an answer warm ahead of requests. */
export async function warm<T>(key: string, ttl: number, load: () => Promise<T>): Promise<void> {
  await refresh(key, ttl, load);
}

/**
 * Marks every cached answer whose key starts with one of `prefixes` as stale, everywhere at once.
 * The old answer keeps being served while the next request refreshes it in the background, so a
 * change never sends someone to a cold source.
 */
export async function forget(...prefixes: string[]) {
  const stale = (raw: string) => JSON.stringify({ ...(JSON.parse(raw) as Entry<unknown>), at: 0 });
  if (!redis || !redisUp()) {
    for (const [key, hit] of memory) if (prefixes.some((p) => key.startsWith(p))) hit.raw = stale(hit.raw);
    return;
  }
  try {
    for (const prefix of prefixes) {
      let cursor = '0';
      do {
        const [next, keys] = await redis.scan(cursor, 'MATCH', `${PREFIX}${prefix}*`, 'COUNT', 500);
        for (const key of keys) {
          const raw = await redis.get(key);
          if (raw) await redis.set(key, stale(raw), 'KEEPTTL');
        }
        cursor = next;
      } while (cursor !== '0');
    }
  } catch {
    // Unreachable Redis: the entries go stale on their own.
  }
}

export async function closeCache() {
  if (!redis) return;
  // quit() waits for replies to commands already sent; disconnect if Redis is the thing that's stuck.
  await Promise.race([redis.quit(), new Promise((r) => setTimeout(r, 2_000).unref())]).catch(() => {});
  redis.disconnect();
}

/** For the status page: null when no Redis is configured, else whether it answered a PING and how fast. */
export async function cachePing(): Promise<{ ok: boolean; ms: number } | null> {
  if (!redis) return null;
  const start = Date.now();
  try {
    const pong = await Promise.race([redis.ping(), new Promise<never>((_, no) => setTimeout(() => no(new Error('timeout')), 3000))]);
    return { ok: pong === 'PONG', ms: Date.now() - start };
  } catch {
    return { ok: false, ms: Date.now() - start };
  }
}

/**
 * What the cache holds for `key` and when it was stored, without loading anything (null on a miss).
 * For readers that must never wait on a source: a background job keeps the key warm with `warm`.
 */
export async function peek<T>(key: string): Promise<{ value: T; at: number } | null> {
  const hit = await read<T>(key).catch(() => MISS);
  return hit === MISS ? null : { value: (hit as Entry<T>).v, at: (hit as Entry<T>).at };
}
