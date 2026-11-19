import { createRequire } from 'node:module';

import type { Redis } from 'ioredis';

import { log } from './env.js';

/**
 * Rate-limit counters that never fail open.
 *
 * Counts live in Redis when it answers, so limits hold across instances and restarts. When Redis errors
 * (down, unreachable, over its plan, a dropped connection) the same request is counted in this process's
 * memory instead. The plugin's own `skipOnError` would let every request through in that case, which turns
 * a Redis outage — or anything an attacker can do to cause one — into "no limits at all", including the
 * caps on sign-in codes. Memory counts are per instance, so the worst case is the limit times the number of
 * instances, never unlimited.
 */

type Result = { current: number; ttl: number };
type Callback = (err: Error | null, res?: Result) => void;
type Store = {
  incr(key: string, cb: Callback, timeWindow: number, max: number): void;
  read(key: string, cb: Callback, timeWindow: number, max: number): void;
  child(routeOptions: unknown): Store;
};
type Params = { continueExceeding?: boolean; exponentialBackoff?: boolean; cache?: number };

const require = createRequire(import.meta.url);
const RedisStore = require('@fastify/rate-limit/store/RedisStore.js') as new (continueExceeding: boolean, exponentialBackoff: boolean, redis: Redis, key?: string) => Store;
const LocalStore = require('@fastify/rate-limit/store/LocalStore.js') as new (continueExceeding: boolean, exponentialBackoff: boolean, cache?: number) => Store;

/** One log line a minute at most: a Redis outage must be visible, not a flood. */
let lastWarned = 0;
function warn(err: Error) {
  if (Date.now() - lastWarned < 60_000) return;
  lastWarned = Date.now();
  log.warn({ err: err.message }, 'rate-limit Redis failed, counting in memory');
}

class FailSafeStore implements Store {
  constructor(
    private readonly remote: Store | null,
    private readonly local: Store,
  ) {}

  private run(method: 'incr' | 'read', key: string, cb: Callback, timeWindow: number, max: number) {
    if (!this.remote) return this.local[method](key, cb, timeWindow, max);
    this.remote[method](
      key,
      // The Redis store answers (err, null) on failure, whatever its type says.
      (err: Error | null, res?: Result | null) => {
        if (!err && res) return cb(null, res);
        warn(err ?? new Error('empty answer'));
        this.local[method](key, cb, timeWindow, max);
      },
      timeWindow,
      max,
    );
  }

  incr(key: string, cb: Callback, timeWindow: number, max: number) {
    this.run('incr', key, cb, timeWindow, max);
  }

  read(key: string, cb: Callback, timeWindow: number, max: number) {
    this.run('read', key, cb, timeWindow, max);
  }

  child(routeOptions: unknown): Store {
    return new FailSafeStore(this.remote?.child(routeOptions) ?? null, this.local.child(routeOptions));
  }
}

/** The store class @fastify/rate-limit instantiates (`store:` option). `redis` null means memory only. */
export function failSafeStore(redis: Redis | null, nameSpace: string) {
  return class extends FailSafeStore {
    constructor(params: Params) {
      const continueExceeding = !!params.continueExceeding;
      const exponentialBackoff = !!params.exponentialBackoff;
      super(
        redis ? new RedisStore(continueExceeding, exponentialBackoff, redis, nameSpace) : null,
        // Room for many distinct callers per route before the oldest counters are dropped.
        new LocalStore(continueExceeding, exponentialBackoff, params.cache ?? 20_000),
      );
    }
  };
}
