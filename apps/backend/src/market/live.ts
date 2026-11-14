/**
 * Live price of a token on Base: the last two hours of one-minute candles from its deepest pool
 * (GeckoTerminal, public), with the newest pool price from DexScreener added as the last point.
 * Pools trade around the clock, so this keeps moving when the US market is closed and the Chainlink
 * NAV is frozen. Both answers are kept for a few seconds so many viewers share one request.
 */
import { shared } from '../cache.js';

export type LivePoint = { t: number; v: number };

async function json<T>(url: string, headers: Record<string, string> = {}): Promise<T> {
  const res = await fetch(url, { headers: { 'user-agent': 'stokd-backend', ...headers }, signal: AbortSignal.timeout(8_000) });
  if (!res.ok) throw new Error(`${new URL(url).host} returned ${res.status}`);
  return (await res.json()) as T;
}

/** Close of each of the last ~2 hours of minutes that had trades, oldest first. */
function candles(pair: string): Promise<LivePoint[]> {
  return shared(`live:candles:${pair.toLowerCase()}`, 15, async () => {
    const body = await json<{ data: { attributes: { ohlcv_list: number[][] } } }>(
      `https://api.geckoterminal.com/api/v2/networks/base/pools/${pair}/ohlcv/minute?aggregate=1&limit=120`,
      { accept: 'application/json;version=20230302' },
    );
    return body.data.attributes.ohlcv_list.map((c) => ({ t: c[0]!, v: c[4]! })).sort((a, b) => a.t - b.t);
  });
}

/** The pool's latest price. */
function latest(pair: string): Promise<number | null> {
  return shared(`live:price:${pair.toLowerCase()}`, 4, async () => {
    const body = await json<{ pairs?: { priceUsd?: string }[] }>(`https://api.dexscreener.com/latest/dex/pairs/base/${pair}`);
    const price = Number(body.pairs?.[0]?.priceUsd);
    return Number.isFinite(price) && price > 0 ? price : null;
  });
}

export async function liveSeries(pair: string) {
  const [series, price] = await Promise.allSettled([candles(pair), latest(pair)]);
  const points = series.status === 'fulfilled' ? [...series.value] : null;
  const last = price.status === 'fulfilled' ? price.value : null;
  if (!points || points.length === 0) return { points: null, price: last };
  const now = Math.floor(Date.now() / 1000);
  if (last != null && now > points.at(-1)!.t) points.push({ t: now, v: last });
  return { points, price: last ?? points.at(-1)!.v };
}
