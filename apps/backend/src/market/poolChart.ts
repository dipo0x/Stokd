/**
 * Candles of a token's own pool on Base, from GeckoTerminal's keyless API: the token's real onchain
 * price, around the clock. The keyless API allows 30 calls a minute for everyone in this process (live
 * trades and the live chart use it too), so this module keeps to its own smaller share and caches hard.
 */
import { shared } from '../cache.js';
import { requestJson } from './fetch.js';

export type PoolPoint = { t: number; v: number };

/** Calls this module may make per rolling minute. */
const PER_MINUTE = 15;
const stamps: number[] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms).unref?.());

async function slot() {
  for (;;) {
    const now = Date.now();
    while (stamps.length && now - stamps[0]! > 60_000) stamps.shift();
    if (stamps.length < PER_MINUTE) {
      stamps.push(now);
      return;
    }
    await sleep(60_000 - (now - stamps[0]!) + 50);
  }
}

/** Which candles to ask for per chart range, and how many. */
export const POOL_RANGES = {
  '1D': { tf: 'minute', aggregate: 15, limit: 96 },
  '1W': { tf: 'hour', aggregate: 1, limit: 168 },
  '1M': { tf: 'hour', aggregate: 4, limit: 180 },
  ALL: { tf: 'day', aggregate: 1, limit: 365 },
} as const;
export type PoolRange = keyof typeof POOL_RANGES;

/** GeckoTerminal's [time, open, high, low, close, volume] rows -> closes, oldest first, junk dropped. */
export function parseOhlcv(list: unknown): PoolPoint[] {
  if (!Array.isArray(list)) return [];
  const out: PoolPoint[] = [];
  for (const row of list) {
    if (!Array.isArray(row)) continue;
    const t = Number(row[0]);
    const v = Number(row[4]);
    if (Number.isFinite(t) && Number.isFinite(v) && v > 0) out.push({ t, v });
  }
  return out.sort((a, b) => a.t - b.t);
}

/**
 * Closes of `pair` for a range, priced in USD per `token` (GeckoTerminal's `token=` picks which side of
 * the pool is quoted). Cached for five minutes; a failure is not cached.
 */
export function poolCandles(pair: string, token: string, range: PoolRange): Promise<PoolPoint[] | null> {
  const r = POOL_RANGES[range];
  return shared(`pool:ohlcv:v1:${pair.toLowerCase()}:${range}`, (v: PoolPoint[] | null) => (v ? 5 * 60 : 0), async () => {
    await slot();
    const body = await requestJson<{ data?: { attributes?: { ohlcv_list?: unknown } } }>(
      `https://api.geckoterminal.com/api/v2/networks/base/pools/${pair}/ohlcv/${r.tf}?aggregate=${r.aggregate}&limit=${r.limit}&currency=usd&token=${token}`,
      { headers: { accept: 'application/json;version=20230302' }, timeoutMs: 10_000, attempts: 2 },
    );
    const pts = parseOhlcv(body.data?.attributes?.ohlcv_list);
    return pts.length > 1 ? pts : null;
  });
}

/** The same, giving up after `waitMs` so a request never waits on the rate limit (the load carries on and fills the cache). */
export function poolCandlesWithin(pair: string, token: string, range: PoolRange, waitMs = 3_000): Promise<PoolPoint[] | null> {
  return Promise.race([poolCandles(pair, token, range).catch(() => null), sleep(waitMs).then(() => null)]);
}
