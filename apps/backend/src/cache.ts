/**
 * Cache for answers that are the same for everyone: the stock list, prices, charts, company facts,
 * squads. Lives in Redis when REDIS_URL is set, so every API instance and the worker share it and it
 * survives deploys; otherwise in this process's memory. Redis being down never fails a request: the
 * answer is worked out from the source instead, and simply isn't kept.
 */
import { Redis } from 'ioredis';

import { env } from './env.js';

/** Bump when a cached shape changes, so a deploy never reads the old one. */
const PREFIX = 'stokd:v1:';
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

const memory = new Map<string, { until: number; raw: string }>();
const pending = new Map<string, Promise<unknown>>();

async function read<T>(key: string): Promise<T | typeof MISS> {
  let raw: string | null = null;
  if (redis) {
    raw = await redis.get(PREFIX + key).catch(() => null);
  } else {
    const hit = memory.get(key);
    if (hit && hit.until > Date.now()) raw = hit.raw;
    else memory.delete(key);
  }
  // Wrapped, so a cached null is still a hit.
  return raw === null ? MISS : (JSON.parse(raw) as { v: T }).v;
}

async function write(key: string, value: unknown, seconds: number) {
  const raw = JSON.stringify({ v: value });
  if (redis) await redis.set(PREFIX + key, raw, 'EX', Math.ceil(seconds)).catch(() => {});
  else memory.set(key, { until: Date.now() + seconds * 1000, raw });
}

/**
 * `load`'s answer for `key`, kept for `ttl` seconds (or a time picked from the answer itself).
 * Callers in this process asking at once share one `load`. Errors are passed on and not kept.
 */
export async function shared<T>(key: string, ttl: number | ((value: T) => number), load: () => Promise<T>): Promise<T> {
  const hit = await read<T>(key);
  if (hit !== MISS) return hit;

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

/** Drops every cached answer whose key starts with one of `prefixes`, everywhere at once. */
export async function forget(...prefixes: string[]) {
  if (!redis) {
    for (const key of memory.keys()) if (prefixes.some((p) => key.startsWith(p))) memory.delete(key);
    return;
  }
  try {
    for (const prefix of prefixes) {
      let cursor = '0';
      do {
        const [next, keys] = await redis.scan(cursor, 'MATCH', `${PREFIX}${prefix}*`, 'COUNT', 500);
        if (keys.length) await redis.unlink(...keys);
        cursor = next;
      } while (cursor !== '0');
    }
  } catch {
    // Unreachable Redis: the entries run out on their own TTLs.
  }
}

export async function closeCache() {
  await redis?.quit().catch(() => {});
}
