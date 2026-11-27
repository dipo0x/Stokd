/**
 * The stock page's price and chart when the token has no Chainlink feed, from the same chain as the
 * list (market/prices.ts): the token's own pool candles when it has a pool on Base, else the underlying
 * share's chart from Nasdaq times the token's multiplier. A token that was never issued is charted as
 * the share itself (`basis: 'share'`), since no token price exists. Every answer says its source.
 */
import { listPrices, type ListPrice } from './prices.js';
import { dexMarkets, type DexMarket } from './dex.js';
import { nasdaqTicker, shareDaily, shareIntraday, type SharePoint } from './nasdaq.js';
import { shareHistory } from './shareHistory.js';
import { poolCandlesWithin, type PoolRange } from './poolChart.js';

export type ChartSource = 'chainlink' | 'pool' | 'nasdaq' | 'history';
export type ChartRange = PoolRange;
type Point = { t: number; v: number };

export type StockRowLike = {
  address: string;
  symbol: string;
  priceFeed: string | null;
  multiplier: number;
  totalSupply?: string | null;
};

const WINDOW_S: Record<ChartRange, number | null> = { '1D': 86_400, '1W': 7 * 86_400, '1M': 30 * 86_400, ALL: null };

/** At most `n` points, evenly spaced, first and last kept. */
export function thinPoints<T>(points: T[], n: number): T[] {
  if (points.length <= n) return points;
  return Array.from({ length: n }, (_, i) => points[Math.round((i * (points.length - 1)) / (n - 1))]!);
}

/** Daily closes inside the range's window (the last `ALL` = everything Nasdaq gave, a year). */
export function dailyWindow(points: SharePoint[], range: ChartRange, now = Date.now()): SharePoint[] {
  const w = WINDOW_S[range];
  return w == null ? points : points.filter((p) => p.t >= now / 1000 - w);
}

/** Never issued: no token exists, so the share is shown as it is. */
export const isNotIssued = (row: Pick<StockRowLike, 'totalSupply'>) => row.totalSupply == null || Number(row.totalSupply) <= 0;

export async function fallbackChart(
  row: StockRowLike,
  range: ChartRange,
  pools?: Record<string, DexMarket>,
): Promise<{ points: Point[] | null; source: ChartSource | null; basis: 'token' | 'share' }> {
  const addr = row.address.toLowerCase();
  const pool = (pools ?? (await dexMarkets().catch(() => ({}) as Record<string, DexMarket>)))[addr];
  if (pool) {
    const pts = await poolCandlesWithin(pool.pair, addr, range, 3_000);
    if (pts && pts.length > 1) return { points: pts, source: 'pool', basis: 'token' };
  }
  const ticker = nasdaqTicker(row.symbol);
  const shareOnly = isNotIssued(row);
  const m = shareOnly ? 1 : row.multiplier || 1;
  const raw = range === '1D' ? await shareIntraday(ticker, 3_000) : await shareDaily(ticker, 3_000).then((d) => (d ? dailyWindow(d, range) : null));
  if (!raw || raw.length < 2) return { points: null, source: null, basis: shareOnly ? 'share' : 'token' };
  return { points: thinPoints(raw, 240).map((p) => ({ t: p.t, v: p.v * m })), source: 'nasdaq', basis: shareOnly ? 'share' : 'token' };
}

/**
 * The stock page's headline price (same chain as the list, waiting briefly on a stale Nasdaq quote) and
 * its day chart: the Chainlink history already read when there is a feed, else the fallback above.
 */
export async function stockPagePrice(row: StockRowLike, feedDay: Point[] | null) {
  const [prices, chart] = await Promise.all([
    listPrices([{ address: row.address, symbol: row.symbol, priceFeed: row.priceFeed, multiplier: row.multiplier }], { waitMs: 2_500 }).catch(
      () => new Map<string, ListPrice>(),
    ),
    row.priceFeed ? { points: feedDay, source: 'chainlink' as const, basis: 'token' as const } : fallbackChart(row, '1D'),
  ]);
  const price = prices.get(row.address.toLowerCase()) ?? null;
  const basis: 'token' | 'share' = price?.source === 'nasdaq' && isNotIssued(row) ? 'share' : 'token';
  return {
    // Never issued: the share's own last sale, no multiplier (today every such token's multiplier is 1 anyway).
    price: price ? { ...price, basis, ...(basis === 'share' && price.sharePrice != null ? { value: price.sharePrice.toFixed(2), multiplier: 1 } : {}) } : null,
    chart: { range: '1D' as const, points: chart.points, source: chart.source, basis: chart.basis },
  };
}

/**
 * The chart's "All" range: the share's whole history since it listed (weekly closes), times the token's multiplier.
 * Null when the history source has nothing, so the caller falls back to the shorter chart it had before.
 */
export async function allTimeChart(row: StockRowLike): Promise<{ points: Point[]; source: 'history'; basis: 'token' | 'share' } | null> {
  const hist = await shareHistory(nasdaqTicker(row.symbol));
  if (!hist) return null;
  const shareOnly = isNotIssued(row);
  const m = shareOnly ? 1 : row.multiplier || 1;
  // About 450 points is plenty for a line, and keeps the reply small for a 40-year history.
  return { points: thinPoints(hist, 450).map((p) => ({ t: p.t, v: p.v * m })), source: 'history', basis: shareOnly ? 'share' : 'token' };
}
