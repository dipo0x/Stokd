/**
 * What an equivalent token is really worth, to judge a venue's quote against something the venue doesn't set.
 *
 *   value of a quote = tokens out x shares per token x price of one underlying share
 *
 * Shares per token: Ondo, Backpack and xStocks mints on Solana are Token-2022 with a "scaled UI amount"
 * multiplier (dividends reinvested: KOon is 1.0239 shares per token on 22 Nov 2026), read from the mint itself.
 * Share price: Stokd's own reference for the Coinbase token of that ticker (market/prices.ts referencePrice,
 * divided by that token's multiplier). Where Stokd has no reference yet, the venue's own indicative price is
 * used and labelled as such ('jupiter'), so a quote is then judged by its spread, not against the market.
 */
import { and, eq } from 'drizzle-orm';

import { shared } from '../cache.js';
import { db, schema } from '../db/client.js';
import { env, log as rootLog } from '../env.js';
import { solanaRpc } from '../providers/alchemy.js';
import { nasdaqTicker, shareQuote } from '../market/nasdaq.js';
import { referencePrice, type PriceSource } from '../market/prices.js';
import { tolerancePct } from '../market/session.js';
import { MARKET_CHAIN_ID } from '../market/sync.js';

const log = rootLog.child({ mod: 'equivalents-ref' });

/** "AAPLc", "AAPLx", "AAPLon", "AAPL.US" to "AAPL". */
export const plainTicker = (symbol: string) => symbol.replace(/\.US$/i, '').replace(/(on|[xc])$/, '').toUpperCase();

export type CoinbaseRow = { address: string; symbol: string; isin: string | null; priceFeed: string | null; multiplier: number };

/** Coinbase's stock rows on Base (the list every equivalent is matched against). */
export function coinbaseRows(): Promise<CoinbaseRow[]> {
  return shared('equiv:cb-rows:v1', 600, async () => {
    const rows = await db
      .select({ address: schema.stocks.address, symbol: schema.stocks.symbol, isin: schema.stocks.isin, priceFeed: schema.stocks.priceFeed, multiplier: schema.stocks.multiplier })
      .from(schema.stocks)
      .where(and(eq(schema.stocks.chainId, MARKET_CHAIN_ID), eq(schema.stocks.active, true)));
    return rows.map((r) => ({ ...r, multiplier: Number(r.multiplier) || 1 }));
  });
}

export type ShareRef = { usdPerShare: number; source: PriceSource; updatedAt: string };

/** Stokd's price for one underlying share of a Coinbase row, or null when it has none. */
export async function shareReference(row: CoinbaseRow): Promise<ShareRef | null> {
  const ref = await referencePrice({ address: row.address, priceFeed: row.priceFeed, multiplier: row.multiplier }).catch(() => null);
  // A price from the Coinbase token's own Base pool can be far from the share (NVAXc's pool trades ~18x it),
  // and a stock whose pool failed the route check is exactly one sent to an equivalent: use the share's last sale.
  if (ref?.source === 'pool') {
    const share = await shareQuote(nasdaqTicker(row.symbol), 3_000).catch(() => null);
    if (share && share.lastSale > 0) return { usdPerShare: share.lastSale, source: 'nasdaq', updatedAt: share.lastTradeAt ?? share.fetchedAt };
  }
  if (!ref || !(ref.usdPerToken > 0) || !(row.multiplier > 0)) return null;
  return { usdPerShare: ref.usdPerToken / row.multiplier, source: ref.source, updatedAt: ref.updatedAt };
}

type MintAccount = { value: ({ data: { parsed?: { info?: { decimals?: number; extensions?: { extension: string; state?: Record<string, unknown> }[] } } } } | null)[] };

/** Shares per token from a mint's scaled-UI-amount extension (1 without one). Pure, for tests. */
export function scaledMultiplier(extensions: { extension: string; state?: Record<string, unknown> }[] | undefined, nowSeconds: number): number {
  const s = extensions?.find((e) => e.extension === 'scaledUiAmountConfig')?.state;
  if (!s) return 1;
  const next = Number(s.newMultiplier);
  const at = Number(s.newMultiplierEffectiveTimestamp);
  const value = next > 0 && at > 0 && at <= nowSeconds ? next : Number(s.multiplier);
  return value > 0 && Number.isFinite(value) ? value : 1;
}

/** Shares per token for many mints, read from Solana (100 per request). Missing or unreadable mints are left out. */
export async function readMultipliers(mints: string[]): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  const now = Math.floor(Date.now() / 1000);
  for (let i = 0; i < mints.length; i += 100) {
    const chunk = mints.slice(i, i + 100);
    try {
      const res = await fetch(await solanaRpc(), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getMultipleAccounts', params: [chunk, { encoding: 'jsonParsed' }] }),
        signal: AbortSignal.timeout(20_000),
      });
      const d = (await res.json()) as { result?: MintAccount };
      d.result?.value.forEach((acc, j) => {
        const info = acc?.data.parsed?.info;
        if (info) out[chunk[j]!] = scaledMultiplier(info.extensions, now);
      });
    } catch (err) {
      log.warn({ err }, 'mint multiplier read failed');
    }
    if (i + 100 < mints.length) await new Promise((r) => setTimeout(r, 400));
  }
  return out;
}

const memo = new Map<string, { value: number; until: number }>();

/** Shares per token for each mint, remembered for 6 hours (they change only on a corporate action). */
export async function sharesPerToken(mints: string[]): Promise<Record<string, number>> {
  const now = Date.now();
  const missing = [...new Set(mints)].filter((m) => (memo.get(m)?.until ?? 0) < now);
  if (missing.length) {
    const read = await readMultipliers(missing);
    for (const [m, v] of Object.entries(read)) memo.set(m, { value: v, until: now + 6 * 3600_000 });
  }
  return Object.fromEntries(mints.flatMap((m) => (memo.has(m) ? [[m, memo.get(m)!.value]] : [])));
}

/** The Coinbase row for an underlying: by ISIN when both sides have one, else by ticker. */
export function rowFor(rows: CoinbaseRow[], e: { isin: string | null; ticker: string }) {
  return rows.find((r) => (r.isin && e.isin ? r.isin === e.isin : plainTicker(r.symbol) === e.ticker)) ?? null;
}

/**
 * Cost of a quote against Stokd's reference for the share, or null when Stokd has no reference for it (the
 * caller then keeps the venue's own valuation). Used by every equivalent's price check.
 */
export async function referenceCost(p: { ticker: string; isin: string | null; mint: string; decimals: number; rawOut: string; usdIn: number }) {
  const row = rowFor(await coinbaseRows(), p);
  const share = row ? await shareReference(row) : null;
  if (!share) return null;
  const spt = (await sharesPerToken([p.mint]))[p.mint];
  if (spt == null) return null;
  const v = fairValue({ rawOut: p.rawOut, decimals: p.decimals, sharesPerToken: spt, share, venueUsdPerShare: null });
  return v ? { costPct: costPct(p.usdIn, v.usd), valueUsd: v.usd, source: v.source } : null;
}

/**
 * USD value of `rawOut` base units of an equivalent token, and what it was valued against. `venueUsdPerShare` is
 * the venue's own price, the fallback when Stokd has no reference for the share.
 */
export function fairValue(p: { rawOut: bigint | string; decimals: number; sharesPerToken: number; share: ShareRef | null; venueUsdPerShare: number | null }) {
  const tokens = Number(BigInt(p.rawOut)) / 10 ** p.decimals;
  const shares = tokens * p.sharesPerToken;
  if (p.share) return { usd: shares * p.share.usdPerShare, source: p.share.source as PriceSource };
  if (p.venueUsdPerShare != null && p.venueUsdPerShare > 0) return { usd: shares * p.venueUsdPerShare, source: 'jupiter' as PriceSource };
  return null;
}

/**
 * A cost that is far *better* than the reference means the reference or the quote is wrong (a stale venue
 * price, a split), not a bargain: such a pair is not offered. Checked live on 23 Nov 2026: Jupiter's listed price
 * for RFQ-only Ondo tokens was off by 10-290% for about 60 of 177 tokens while their quotes were within 2% of
 * Nasdaq's last sale, which is why Ondo is only ever judged against Stokd's own reference.
 */
export const plausible = (cost: number) => cost >= -tolerancePct();

/** All-in cost of paying `usdIn` for `valueUsd`, in percent, 2 dp. Negative means more than the reference. */
export const costPct = (usdIn: number, valueUsd: number) => Math.round(((usdIn - valueUsd) / usdIn) * 10_000) / 100;
