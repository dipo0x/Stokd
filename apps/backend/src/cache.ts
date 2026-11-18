/**
 * Cache for answers that are the same for everyone: the stock list, prices, charts, company facts,
 * squads. Lives in Redis when REDIS_URL is set, so every API instance and the worker share it and it
 * survives deploys; otherwise in this process's memory. Redis being down never fails a request: the
 * answer is worked out from the source instead, and simply isn't kept.
 */
import { Redis } from 'ioredis';

import { env } from './env.js';

/** Bump when a cached shape changes, so a deploy never reads the old one. */
const PREFIX = 'stokd:v2:';
const MISS = Symbol('miss');

const redis = env.REDIS_URL
  ? new Redis(env.REDIS_URL, {
      // Fail fast while disconnected rather than queueing: the source is always a fallback.
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      connectTimeout: 2_000,
    })
  : null;

let healthy = true;
redis?.on('error', (err) => {
  if (healthy) console.warn(`[cache] Redis unavailable, serving from source: ${err.message}`);
  healthy = false;
});
redis?.on('ready', () => {
  healthy = true;
});

type Entry<T> = { v: T; at: number };

const memory = new Map<string, { until: number; raw: string }>();
const pending = new Map<string, Promise<unknown>>();

async function read<T>(key: string): Promise<Entry<T> | typeof MISS> {
  let raw: string | null = null;
  if (redis) {
    raw = await redis.get(PREFIX + key).catch(() => null);
  } else {
    const hit = memory.get(key);
    if (hit && hit.until > Date.now()) raw = hit.raw;
    else memory.delete(key);
  }
  // Wrapped, so a cached null is still a hit.
  return raw === null ? MISS : (JSON.parse(raw) as Entry<T>);
}

/** How long an answer is kept for serving after it goes stale: long, so nobody waits on a refresh. */
const keepFor = (ttl: number) => Math.max(ttl * 20, 3600);

async function write(key: string, value: unknown, ttl: number) {
  const raw = JSON.stringify({ v: value, at: Date.now() } satisfies Entry<unknown>);
  const seconds = keepFor(ttl);
  if (redis) await redis.set(PREFIX + key, raw, 'EX', seconds).catch(() => {});
  else memory.set(key, { until: Date.now() + seconds * 1000, raw });
}

/** Works `load` out once at a time per key and stores the answer. Errors are passed on, not kept. */
function refresh<T>(key: string, ttl: number | ((value: T) => number), load: () => Promise<T>): Promise<T> {
  const running = pending.get(key);
  if (running) return running as Promise<T>;
  const promise = load()
    .then(async (value) => {
      const seconds = typeof ttl === 'function' ? ttl(value) : ttl;
      if (seconds > 0) await write(key, value, seconds);
      return value;
    })
    .finally(() => pending.delete(key));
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

  const freshFor = (typeof ttl === 'function' ? ttl(hit.v) : ttl) * 1000;
  if (Date.now() - hit.at > freshFor) refresh(key, ttl, load).catch(() => {});
  return hit.v;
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
  if (!redis) {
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
  await redis?.quit().catch(() => {});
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
