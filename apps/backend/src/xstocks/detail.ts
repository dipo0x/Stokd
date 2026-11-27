/**
 * The stock page for a stock bought on Solana (an xStock), in the same shape as a Base stock's page so the
 * apps draw both the same way. Everything is from real sources:
 *
 *   Price and 24h move     Jupiter (live)
 *   Chart                  GeckoTerminal candles from the stock's deepest Solana pool, else (GeckoTerminal's free
 *                          tier is often rate-limited) the share's own chart from Nasdaq, labelled as the share
 *   Company profile        Wikidata (matched on the company's ISIN from the issuer) and Wikipedia
 *   Financials             SEC EDGAR company facts
 *   News                   Google News search
 *
 * A source that's down leaves its section null, never invented.
 */
import { shared } from '../cache.js';
import { log as rootLog } from '../env.js';
import { companyByIsin } from '../market/company.js';
import { dailyWindow, thinPoints } from '../market/stockChart.js';
import { nasdaqTicker, shareDaily, shareIntraday } from '../market/nasdaq.js';
import { shareHistory } from '../market/shareHistory.js';
import { requestJson } from '../market/fetch.js';
import { fundamentalsByCik } from '../market/fundamentals.js';
import { newsFor } from '../market/news.js';
import { cikByTicker } from '../market/secTickers.js';
import type { Point } from '../chain/nav.js';
import { xstockByMint, type XStock } from './index.js';

const log = rootLog.child({ mod: 'xstocks-detail' });
const GECKO = 'https://api.geckoterminal.com/api/v2/networks/solana';

export type ChartRange = '1D' | '1W' | '1M' | 'ALL';
/** Candle size and count per range: GeckoTerminal's timeframe, aggregate and limit. */
const CANDLES: Record<ChartRange, { tf: 'minute' | 'hour' | 'day'; agg: number; limit: number; seconds: number | null }> = {
  '1D': { tf: 'minute', agg: 15, limit: 96, seconds: 86_400 },
  '1W': { tf: 'hour', agg: 1, limit: 168, seconds: 7 * 86_400 },
  '1M': { tf: 'hour', agg: 4, limit: 180, seconds: 30 * 86_400 },
  ALL: { tf: 'day', agg: 1, limit: 1000, seconds: null },
};

/** The stock's deepest pool on Solana. GeckoTerminal's free API allows about 30 calls a minute, so cache hard. */
function topPool(mint: string) {
  return shared(`xstocks:pool:${mint}`, (v: string | null) => (v ? 6 * 3600 : 300), async () => {
    const d = await requestJson<{ data: { attributes: { address: string; reserve_in_usd?: string } }[] }>(`${GECKO}/tokens/${mint}/pools?page=1`);
    const best = [...d.data].sort((a, b) => Number(b.attributes.reserve_in_usd ?? 0) - Number(a.attributes.reserve_in_usd ?? 0))[0];
    return best?.attributes.address ?? null;
  });
}

/** Closing prices over a range, oldest first, in unix seconds like the Base charts. Null when there's no pool or no trades. */
export function xstockChart(mint: string, range: ChartRange): Promise<Point[] | null> {
  const c = CANDLES[range];
  return shared(`xstocks:chart:${mint}:${range}`, (v: Point[] | null) => (v ? (range === '1D' ? 120 : 900) : 300), async () => {
    try {
      const pool = await topPool(mint);
      if (!pool) return null;
      const url = `${GECKO}/pools/${pool}/ohlcv/${c.tf}?aggregate=${c.agg}&limit=${c.limit}&currency=usd&token=${mint}`;
      const d = await requestJson<{ data?: { attributes?: { ohlcv_list?: [number, number, number, number, number, number][] } } }>(url);
      const since = c.seconds == null ? 0 : Date.now() / 1000 - c.seconds;
      const points = (d.data?.attributes?.ohlcv_list ?? [])
        .map(([t, , , , close]) => ({ t, v: close }))
        .filter((p) => p.t >= since && p.v > 0)
        .sort((a, b) => a.t - b.t);
      return points.length > 1 ? points : null;
    } catch (err) {
      log.warn({ err, mint, range }, 'xstock chart failed');
      return null;
    }
  });
}

export type XChart = { points: Point[] | null; source: 'pool' | 'nasdaq' | 'history' | null; basis: 'token' | 'share' };

/**
 * The chart the page shows: the token's own pool candles, else the underlying share's chart from Nasdaq (the
 * token is 1:1 backed by the share). The share chart says so (`basis: 'share'`) and is never relabelled as the token.
 */
export async function xstockChartFor(mint: string, ticker: string, range: ChartRange): Promise<XChart> {
  // "All" is the share's whole life since it listed, not just the token's.
  if (range === 'ALL') {
    const hist = await shareHistory(nasdaqTicker(ticker)).catch(() => null);
    if (hist) return { points: thinPoints(hist, 450), source: 'history', basis: 'share' };
  }
  const pool = await xstockChart(mint, range);
  if (pool) return { points: pool, source: 'pool', basis: 'token' };
  try {
    const t = nasdaqTicker(ticker);
    const raw = range === '1D' ? await shareIntraday(t, 3_000) : await shareDaily(t, 3_000).then((d) => (d ? dailyWindow(d, range) : null));
    if (raw && raw.length > 1) return { points: thinPoints(raw, 240), source: 'nasdaq', basis: 'share' };
  } catch (err) {
    log.warn({ err, mint, range }, 'xstock share chart failed');
  }
  return { points: null, source: null, basis: 'token' };
}

function summarize(points: Point[] | null) {
  if (!points || points.length < 2) return null;
  const first = points[0]!.v;
  const last = points.at(-1)!.v;
  const values = points.map((p) => p.v);
  return { open: first, high: Math.max(...values), low: Math.min(...values), change: last - first, changePct: ((last - first) / first) * 100 };
}

const settled = <T>(p: PromiseSettledResult<T>) => (p.status === 'fulfilled' ? p.value : null);

/**
 * The stock behind a Solana mint: a listed xStock, else any other issuer's equivalent that passed its price
 * check (Ondo, Backpack), in the same shape, so every equivalent has a page (and a notification can open one).
 */
async function stockForMint(mint: string): Promise<XStock & { issuer: 'xstocks' | 'ondo' | 'backpack' }> {
  try {
    return { ...(await xstockByMint(mint)), issuer: 'xstocks' };
  } catch (err) {
    const { equivalentByMint } = await import('../equivalents/index.js');
    const e = await equivalentByMint(mint);
    if (!e) throw err;
    return { symbol: e.ticker, name: e.name, mint: e.mint, decimals: e.decimals, logo: e.logo, price: e.price, change24hPct: e.change24hPct, liquidityUsd: e.liquidityUsd ?? 0, costPct: e.costPct, isin: e.isin, issuer: e.issuer };
  }
}

/** One xStock's page. `stock` is from the live list, so price and depth are at most a minute old. */
export async function xstockDetail(mint: string) {
  const s = await stockForMint(mint);
  return shared(`xstocks:detail:${mint}`, 60, async () => {
    const [day, all, company] = await Promise.allSettled([
      xstockChartFor(mint, s.symbol, '1D'),
      xstockChartFor(mint, s.symbol, 'ALL'),
      s.isin ? companyByIsin(s.isin) : Promise.resolve(null),
    ]);
    const co = settled(company);
    const cik = co?.cik ?? (await cikByTicker(s.symbol).catch(() => null));
    const [fundamentals, news] = await Promise.allSettled([cik ? fundamentalsByCik(cik) : null, newsFor(co?.name ?? s.name)]);
    const f = settled(fundamentals);
    const price = s.price;
    const previous = price != null && s.change24hPct != null ? price / (1 + s.change24hPct / 100) : null;
    const shares = f?.sharesOutstanding?.value ?? null;
    const eps = f?.ttm.eps ?? null;
    return {
      stock: { address: mint, symbol: s.symbol, name: s.name, decimals: s.decimals, icon: s.logo },
      chain: 'solana' as const,
      xstock: { mint, costPct: s.costPct, liquidityUsd: s.liquidityUsd },
      quote:
        price != null
          ? {
              nav: price,
              updatedAt: new Date().toISOString(),
              previous,
              change24h: previous != null ? price - previous : null,
              change24hPct: s.change24hPct,
              day: summarize(settled(day)?.points ?? null),
              sinceListing: summarize(settled(all)?.points ?? null),
              hasFeed: true,
            }
          : null,
      chart: { range: '1D', points: settled(day)?.points ?? null, source: settled(day)?.source ?? null, basis: settled(day)?.basis ?? 'token' },
      stats: {
        sharePrice: price,
        marketCap: price != null && shares != null ? price * shares : null,
        peRatio: price != null && eps != null && eps > 0 ? price / eps : null,
        dividendYield: price && f?.ttm.dividendsPerShare ? (f.ttm.dividendsPerShare / price) * 100 : null,
      },
      token: null,
      company: co,
      fundamentals: f,
      news: settled(news),
      sources: {
        token: s.issuer === 'ondo' ? 'https://ondo.finance/global-markets' : s.issuer === 'backpack' ? 'https://backpack.exchange' : 'https://xstocks.fi',
        price: `https://jup.ag/tokens/${mint}`,
        company: co?.wikipediaUrl ?? null,
        financials: f?.source ?? null,
      },
    };
  });
}
