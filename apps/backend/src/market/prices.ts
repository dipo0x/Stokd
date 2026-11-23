/**
 * The price shown for each stock, always with its source.
 *
 * OWNER: the "Prices and flows" workstream. One chain for every token, used by the list, the stock page
 * and `referencePrice` alike:
 *
 *   1. chainlink  the Chainlink NAV feed on Base, where the token has one (13 tokens today)
 *   2. pool       the token's deepest USDC pool on Base (DexScreener), where one exists
 *   3. nasdaq     the underlying share's last sale (market/nasdaq.ts) times the token's multiplier
 *
 * A token none of them prices has no price: never a made-up one.
 */
import { and, eq } from 'drizzle-orm';
import type { Address } from 'viem';

import { readNav, readSeries } from '../chain/nav.js';
import { db, schema } from '../db/client.js';
import { dexMarkets, type DexMarket } from './dex.js';
import { cachedDaily, cachedQuote, nasdaqTicker, shareQuote, type MarketStatus, type SharePoint, type ShareQuote } from './nasdaq.js';
import { poolCandlesWithin } from './poolChart.js';
import { MARKET_CHAIN_ID } from './sync.js';

export type PriceSource = 'chainlink' | 'pool' | 'nasdaq' | 'jupiter';

export type ListPrice = {
  /** USD per token, 2 dp string. */
  value: string;
  updatedAt: string;
  change24hPct: number | null;
  /** Last 7 days, oldest first; null when there's too little history. */
  spark: number[] | null;
  source: PriceSource;
  /** Plain English name of the source ("Chainlink NAV", "Pool price", "NYSE last sale x 1.02"), for agents and logs. The apps build their own, translated, from the fields below. */
  label?: string;
  /** The US market session as Nasdaq last reported it; null where it doesn't apply or isn't known. */
  marketStatus?: MarketStatus | null;
  /** nasdaq: where the underlying share is listed ("Nasdaq", "NYSE", ...). */
  exchange?: string | null;
  /** nasdaq: last sale of ONE underlying share; `value` is this times `multiplier`. */
  sharePrice?: number | null;
  /** Shares per token used for `value`. */
  multiplier?: number;
  /** nasdaq: false when the last sale is a close given as a date only (market closed). */
  hasTime?: boolean;
  /** pool: the venue DexScreener names ("aerodrome", "uniswap", ...). */
  venue?: string | null;
};

export type PriceRow = { address: string; symbol: string; priceFeed: string | null; multiplier: number };

/** A Nasdaq quote older than this is not shown at all (a ticker Nasdaq stopped answering for). */
const MAX_QUOTE_AGE_MS = 7 * 86_400_000;

export type PriceInputs = {
  nav: { value: number; updatedAt: string; dayAgo: number | null } | null;
  pool: Pick<DexMarket, 'dex' | 'priceUsd' | 'change24hPct'> | null;
  quote: ShareQuote | null;
  multiplier: number;
  now?: number;
};

const round2 = (n: number) => n.toFixed(2);

/** English label for a price, matching what the apps show. */
export function priceLabel(p: Pick<ListPrice, 'source' | 'exchange' | 'multiplier'>): string {
  if (p.source === 'chainlink') return 'Chainlink NAV';
  if (p.source === 'pool') return 'Pool price';
  if (p.source === 'jupiter') return 'Solana market price';
  const m = p.multiplier ?? 1;
  return `${p.exchange ?? 'Nasdaq'} last sale${Math.abs(m - 1) > 0.00005 ? ` x ${Number.isInteger(m) ? m : m.toFixed(2)}` : ''}`;
}

/**
 * Which source prices a token, and the price it gives (without the sparkline). Pure: every input is
 * passed in. Chainlink beats a pool (the issuer's own reference), a pool beats the share price (it is
 * the token's own market), and the share price needs a quote no older than a week.
 */
export function choosePrice(i: PriceInputs): Omit<ListPrice, 'spark'> | null {
  const now = i.now ?? Date.now();
  const status = i.quote?.marketStatus ?? null;
  if (i.nav && i.nav.value > 0) {
    const p = {
      value: round2(i.nav.value),
      updatedAt: i.nav.updatedAt,
      change24hPct: i.nav.dayAgo ? ((i.nav.value - i.nav.dayAgo) / i.nav.dayAgo) * 100 : null,
      source: 'chainlink' as const,
      marketStatus: status,
      multiplier: i.multiplier,
    };
    return { ...p, label: priceLabel(p) };
  }
  if (i.pool?.priceUsd != null && i.pool.priceUsd > 0) {
    const p = {
      value: round2(i.pool.priceUsd),
      updatedAt: new Date(now).toISOString(),
      change24hPct: i.pool.change24hPct,
      source: 'pool' as const,
      // Pools trade around the clock: no session applies.
      marketStatus: null,
      multiplier: i.multiplier,
      venue: i.pool.dex,
    };
    return { ...p, label: priceLabel(p) };
  }
  const q = i.quote;
  if (q && q.lastSale > 0 && now - Date.parse(q.fetchedAt) < MAX_QUOTE_AGE_MS) {
    const p = {
      value: round2(q.lastSale * i.multiplier),
      updatedAt: q.lastTradeAt ?? q.fetchedAt,
      change24hPct: q.changePct,
      source: 'nasdaq' as const,
      marketStatus: q.marketStatus,
      exchange: q.exchange,
      sharePrice: q.lastSale,
      multiplier: i.multiplier,
      hasTime: q.lastTradeHasTime,
    };
    return { ...p, label: priceLabel(p) };
  }
  return null;
}

/** Up to `n` values evenly picked from `values` (first and last kept). */
export function thin(values: number[], n: number): number[] {
  if (values.length <= n) return values;
  return Array.from({ length: n }, (_, i) => values[Math.round((i * (values.length - 1)) / (n - 1))]!);
}

/** The last 7 days of daily closes, plus the latest sale when it is newer, times the multiplier. Null under 3 points. */
export function shareSpark(daily: SharePoint[] | null, quote: ShareQuote | null, multiplier: number, now = Date.now()): number[] | null {
  if (!daily) return null;
  const since = now / 1000 - 7 * 86_400;
  const pts = daily.filter((p) => p.t >= since);
  const last = quote?.lastTradeAt ? Date.parse(quote.lastTradeAt) / 1000 : null;
  if (quote && last != null && (pts.length === 0 || last > pts.at(-1)!.t + 60)) pts.push({ t: last, v: quote.lastSale });
  return pts.length >= 3 ? pts.map((p) => p.v * multiplier) : null;
}

const within = <T>(ms: number, p: Promise<T>) => Promise.race([p, new Promise<null>((res) => setTimeout(() => res(null), ms).unref?.())]);

/**
 * Lowercase address -> price, for the rows that have one. A row with no source simply has no price.
 * `waitMs` > 0 (one stock page) lets a stale Nasdaq quote be refreshed for that long; the list (0) only
 * reads what the background sweep cached.
 */
export async function listPrices(rows: PriceRow[], opts: { waitMs?: number } = {}): Promise<Map<string, ListPrice>> {
  const out = new Map<string, ListPrice>();
  const pools = await dexMarkets().catch(() => ({}) as Record<string, DexMarket>);
  await Promise.all(
    rows.map(async (r) => {
      const addr = r.address.toLowerCase();
      const ticker = nasdaqTicker(r.symbol);
      const [nav, quote] = await Promise.all([
        r.priceFeed ? readNav(r.priceFeed as Address).catch(() => null) : null,
        opts.waitMs ? shareQuote(ticker, opts.waitMs).catch(() => null) : cachedQuote(ticker).catch(() => null),
      ]);
      const pool = pools[addr] ?? null;
      const chosen = choosePrice({ nav, pool, quote, multiplier: r.multiplier || 1 });
      if (!chosen) return;
      let spark: number[] | null = null;
      // A slow source must not hold the whole list: no sparkline this time, it fills in once cached.
      if (chosen.source === 'chainlink') spark = await within(4000, readSeries(r.priceFeed as Address).catch(() => null));
      else if (chosen.source === 'pool' && pool) {
        const pts = await poolCandlesWithin(pool.pair, addr, '1W', 2000);
        spark = pts && pts.length >= 3 ? thin(pts.map((p) => p.v), 28) : null;
      } else if (chosen.source === 'nasdaq') spark = shareSpark(await cachedDaily(ticker).catch(() => null), quote, r.multiplier || 1);
      out.set(addr, { ...chosen, spark });
    }),
  );
  return out;
}

export type Reference = {
  /** Fair USD value of ONE TOKEN (share price x multiplier). */
  usdPerToken: number;
  source: PriceSource;
  updatedAt: string;
  /** English label of the source, as on `ListPrice`. */
  label?: string;
  marketStatus?: MarketStatus | null;
};

/**
 * Stokd's own fair value for one token, for judging router quotes (never trust a router's USD figures).
 * Same chain as the list: Chainlink NAV, else the deepest pool's price, else the share's last sale x
 * multiplier. Waits at most a few seconds on a stale Nasdaq quote. `symbol` is looked up when not given.
 */
export async function referencePrice(row: { address: string; priceFeed: string | null; multiplier: number; symbol?: string }): Promise<Reference | null> {
  let symbol = row.symbol;
  if (!symbol) {
    const found = await db
      .select({ symbol: schema.stocks.symbol })
      .from(schema.stocks)
      .where(and(eq(schema.stocks.chainId, MARKET_CHAIN_ID), eq(schema.stocks.address, row.address.toLowerCase())))
      .limit(1)
      .catch(() => []);
    symbol = found[0]?.symbol;
  }
  const nav = row.priceFeed ? await readNav(row.priceFeed as Address).catch(() => null) : null;
  const pool = nav ? null : ((await dexMarkets().catch(() => ({}) as Record<string, DexMarket>))[row.address.toLowerCase()] ?? null);
  const needQuote = !nav && !(pool?.priceUsd && pool.priceUsd > 0);
  const quote = needQuote && symbol ? await shareQuote(nasdaqTicker(symbol), 3_000).catch(() => null) : null;
  const p = choosePrice({ nav, pool, quote, multiplier: row.multiplier || 1 });
  if (!p) return null;
  // Unrounded, for money checks: `value` is the 2 dp display string.
  const usdPerToken = p.source === 'chainlink' ? nav!.value : p.source === 'pool' ? pool!.priceUsd! : quote!.lastSale * (row.multiplier || 1);
  return { usdPerToken, source: p.source, updatedAt: p.updatedAt, label: p.label, marketStatus: p.marketStatus ?? null };
}
