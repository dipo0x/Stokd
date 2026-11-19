import { Redis } from 'ioredis';
import { afterAll, describe, expect, it } from 'vitest';

import { failSafeStore } from '../../src/rateLimitStore.js';

type Res = { current: number; ttl: number };
type Store = {
  incr(key: string, cb: (e: Error | null, r?: Res) => void, timeWindow: number, max: number): void;
  read(key: string, cb: (e: Error | null, r?: Res) => void, timeWindow: number, max: number): void;
  child(o: unknown): Store;
};
const route = (url: string) => ({ routeInfo: { method: 'GET', url }, continueExceeding: false, exponentialBackoff: false });
const call = (store: Store, method: 'incr' | 'read', key: string) =>
  new Promise<Res>((resolve, reject) => store[method](key, (e, r) => (e || !r ? reject(e) : resolve(r)), 60_000, 3));

// Nothing listens on port 1: every command fails at once, the way a Redis outage looks to the limiter.
const dead = new Redis('redis://127.0.0.1:1', { enableOfflineQueue: false, maxRetriesPerRequest: 1, connectTimeout: 200, retryStrategy: () => 500, lazyConnect: true });
dead.on('error', () => {});
afterAll(() => dead.disconnect());

describe('failSafeStore', () => {
  it('keeps counting in memory when Redis fails, instead of letting everything through', async () => {
    const Store = failSafeStore(dead, 'test:');
    const store = (new Store({}) as unknown as Store).child(route('/a'));
    const seen = [];
    for (let i = 0; i < 5; i++) seen.push((await call(store, 'incr', '1.2.3.4')).current);
    expect(seen).toEqual([1, 2, 3, 4, 5]);
    // A look that doesn't count sees the same number.
    expect((await call(store, 'read', '1.2.3.4')).current).toBe(5);
  });

  it('counts each caller and each route separately', async () => {
    const Store = failSafeStore(null, 'test:');
    const root = new Store({}) as unknown as Store;
    const a = root.child(route('/a'));
    const b = root.child(route('/b'));
    await call(a, 'incr', 'x');
    await call(a, 'incr', 'x');
    expect((await call(a, 'incr', 'y')).current).toBe(1);
    expect((await call(b, 'incr', 'x')).current).toBe(1);
    expect((await call(a, 'incr', 'x')).current).toBe(3);
  });
});
