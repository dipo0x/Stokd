/**
 * The stock page: everything public about one tokenized stock, from real sources only.
 *
 *   Token facts, NAV, supply, multiplier  Coinbase Tokenized Stocks API
 *   Price and chart                       Chainlink NAV feed on Base; else the token pool; else the share on Nasdaq
 *   Company profile                       Wikidata (matched on ISIN) and Wikipedia
 *   Financials, shares outstanding        SEC EDGAR company facts
 *   News                                  Google News search
 *
 * Each part is fetched independently; one source being down leaves that section null, never invented.
 */
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Address } from 'viem';
import { z } from 'zod';

import { readHistory, readNav, type Point } from '../chain/nav.js';
import { shared } from '../cache.js';
import { db, schema } from '../db/client.js';
import { addressParam, HttpError, parse } from '../http.js';
import { companyByIsin } from '../market/company.js';
import { fundamentalsByCik } from '../market/fundamentals.js';
import { cikByTicker } from '../market/secTickers.js';
import { newsFor } from '../market/news.js';
import { baseRoutes } from '../market/routable.js';
import { MARKET_CHAIN_ID } from '../market/sync.js';
import { tokenInfo } from '../market/token.js';
import { flowsFor } from '../market/flows.js';
import { allTimeChart, fallbackChart, stockPagePrice } from '../market/stockChart.js';
import { equivalents, pickEquivalent } from '../equivalents/index.js';
import { xstockChart, xstockChartFor, xstockDetail } from '../xstocks/detail.js';

/** A stock page id: a Base token address, or a Solana mint for a stock bought on Solana. */
const solanaMint = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const stockId = z.union([addressParam, z.string().regex(solanaMint)]);
const isMint = (id: string) => !id.startsWith('0x') && solanaMint.test(id);

/**
 * For a Base-listed stock with no market on Base: the 1:1 equivalent from another issuer (Ondo, Backpack or an
 * xStock) to buy instead, when one passes its price check (equivalents/index.ts). Same choice as the list.
 */
async function xstockFor(symbol: string) {
  const e = pickEquivalent(await equivalents().catch(() => []), { symbol, isin: null });
  return e ? { mint: e.mint, costPct: e.costPct, liquidityUsd: e.liquidityUsd, equivalent: e } : null;
}

const RANGES = { '1D': 86_400, '1W': 7 * 86_400, '1M': 30 * 86_400, ALL: null } as const;
type Range = keyof typeof RANGES;

/**
 * Financials by the SEC ID the profile gave, else by the SEC's own ticker list. The token symbol is
 * the share ticker plus the issuer's "c" suffix.
 */
async function fundamentalsFor(cik: string | null, symbol: string) {
  const id = cik ?? (await cikByTicker(symbol.replace(/c$/, '')));
  return id ? fundamentalsByCik(id) : null;
}

const settled = <T>(p: PromiseSettledResult<T>) => (p.status === 'fulfilled' ? p.value : null);

async function stockRow(address: string) {
  const row = await db.query.stocks.findFirst({
    where: and(eq(schema.stocks.chainId, MARKET_CHAIN_ID), eq(schema.stocks.address, address.toLowerCase())),
  });
  if (!row) throw new HttpError(404, 'not_found', 'No such stock');
  return row;
}

/** Change across a chart: first point to last. */
function summarize(points: Point[] | null) {
  if (!points || points.length < 2) return null;
  const first = points[0]!.v;
  const last = points.at(-1)!.v;
  const values = points.map((p) => p.v);
  return { open: first, high: Math.max(...values), low: Math.min(...values), change: last - first, changePct: ((last - first) / first) * 100 };
}

/** One stock's whole page, shared by everyone for a minute and kept warm for every stock (keepStockPagesWarm). */
export function stockDetail(address: string) {
  return shared(`stock:detail:v3:${address.toLowerCase()}`, (v: { quote: { hasFeed: boolean } | null; price?: unknown; chart: { points: unknown }; company: unknown; token: unknown }) => ((v.quote?.hasFeed || v.price) && !v.chart.points ? 10 : !v.token || !v.company ? 5 : 60), async () => {
    const row = await stockRow(address);
    const feed = row.priceFeed as Address | null;

    const [token, nav, day, all] = await Promise.allSettled([
      tokenInfo(row.address),
      feed ? readNav(feed) : null,
      feed ? readHistory(feed, RANGES['1D'], 96) : null,
      feed ? readHistory(feed, null, 120) : null,
    ]);
    const t = settled(token);
    const company = t?.isin ? await companyByIsin(t.isin).catch(() => null) : null;
    const [fundamentals, news] = await Promise.allSettled([
      fundamentalsFor(company?.cik ?? null, row.symbol),
      newsFor(company?.name ?? row.name),
    ]);
    const f = settled(fundamentals);
    const n = settled(nav);
    // The headline price and day chart from the same source chain as the list (Chainlink, pool, Nasdaq).
    const priced = await stockPagePrice(row, settled(day));

    // The token tracks the share times a multiplier (reinvested dividends etc.), so the share
    // price is NAV / multiplier. Market cap and ratios are about the company, so they use that.
    const multiplier = t?.multiplier ?? 1;
    const navValue = n?.value ?? t?.nav_price ?? null;
    const sharePrice = navValue != null ? navValue / multiplier : (priced.price?.sharePrice ?? null);
    const shares = f?.sharesOutstanding?.value ?? null;
    const eps = f?.ttm.eps ?? null;

    return {
      stock: { address: row.address, symbol: row.symbol, name: row.name, decimals: row.decimals, icon: row.icon },
      // Bought on Base when it has a market there; otherwise on Solana through its xStock, when there is one.
      chain: (await baseRoutes().catch(() => ({}) as Record<string, unknown>))[row.address.toLowerCase()] ? ('base' as const) : (await xstockFor(row.symbol)) ? ('solana' as const) : ('base' as const),
      xstock: (await baseRoutes().catch(() => ({}) as Record<string, unknown>))[row.address.toLowerCase()] ? null : await xstockFor(row.symbol),
      quote: navValue != null
        ? {
            nav: navValue,
            updatedAt: n?.updatedAt ?? t?.nav_price_updated_at ?? null,
            previous: n?.dayAgo ?? null,
            change24h: n?.dayAgo != null ? navValue - n.dayAgo : null,
            change24hPct: n?.dayAgo ? ((navValue - n.dayAgo) / n.dayAgo) * 100 : null,
            day: summarize(settled(day)),
            sinceListing: summarize(settled(all)),
            hasFeed: Boolean(feed),
          }
        : null,
      chart: priced.chart,
      /** The page's price with its source (chainlink | pool | nasdaq) and label fields; `basis: 'share'` = the underlying share, no token exists. */
      price: priced.price,
      stats: {
        sharePrice,
        marketCap: sharePrice != null && shares != null ? sharePrice * shares : null,
        peRatio: sharePrice != null && eps != null && eps > 0 ? sharePrice / eps : null,
        dividendYield: sharePrice && f?.ttm.dividendsPerShare ? (f.ttm.dividendsPerShare / sharePrice) * 100 : null,
      },
      token: t
        ? {
            description: t.description ?? null,
            isin: t.isin ?? null,
            adgmIsin: t.adgm_isin ?? null,
            multiplier,
            totalSupply: t.total_supply ?? null,
            /** Dollar value of every token in circulation at today's NAV. */
            onchainValue: t.total_supply != null && navValue != null ? t.total_supply * navValue : null,
            firstMint: t.first_mint_date ?? null,
            pausedFeatures: t.paused_features ?? [],
          }
        : null,
      company,
      fundamentals: f,
      news: settled(news),
      sources: {
        token: 'https://docs.base.org/sdks/tokenized-stocks/overview',
        price: feed ? `https://basescan.org/address/${feed}` : null,
        company: company?.wikipediaUrl ?? null,
        financials: f?.source ?? null,
      },
    };
  });
}

export async function marketRoutes(app: FastifyInstance) {
  app.get('/v1/stocks/:address/chart', async (req) => {
    const { address } = parse(z.object({ address: stockId }), req.params);
    const { range } = parse(z.object({ range: z.enum(['1D', '1W', '1M', 'ALL']).default('1D') }), req.query);
    if (isMint(address)) {
      const ticker = (await xstockDetail(address).catch(() => null))?.stock.symbol;
      const c = ticker ? await xstockChartFor(address, ticker, range) : { points: await xstockChart(address, range), source: 'pool' as const, basis: 'token' as const };
      return { range, points: c.points, summary: summarize(c.points), source: c.source, basis: c.basis };
    }
    const row = await stockRow(address);
    // "All" is the share's whole life since it listed, not just the token's (a pool or a feed only goes back to launch).
    if (range === 'ALL') {
      const all = await allTimeChart(row).catch(() => null);
      if (all) return { range, points: all.points, summary: summarize(all.points), source: all.source, basis: all.basis };
    }
    // No feed: the token's pool candles, else the share's chart from Nasdaq (x multiplier). `source` says which.
    if (!row.priceFeed) {
      const c = await fallbackChart(row, range as Range);
      return { range, points: c.points, summary: summarize(c.points), source: c.source, basis: c.basis };
    }
    const points = await readHistory(row.priceFeed as Address, RANGES[range as Range], range === '1D' ? 96 : 120);
    return { range, points, summary: summarize(points), source: 'chainlink' as const, basis: 'token' as const };
  });

  app.get('/v1/stocks/:address/detail', async (req) => {
    const { address } = parse(z.object({ address: stockId }), req.params);
    if (isMint(address)) return xstockDetail(address);
    // The whole page for a minute: its parts keep their own, longer lifetimes underneath.
    // A page whose price feed gave no chart is most likely a failed read: keep it only briefly.
    // Likewise a page missing its company facts or token record: a source failed, so look again in seconds.
    // (v2: drops pages cached by older code while those sources were failing.)
    return stockDetail(address);
  });

  // Tokens created and redeemed (mints and burns on Base) and how supply moved. Same for everyone: 30 s.
  app.get('/v1/stocks/:address/flows', async (req) => {
    const { address } = parse(z.object({ address: addressParam }), req.params);
    const view = await shared(`stock:flows:v1:${address.toLowerCase()}`, 30, () => flowsFor(address));
    if (!view) throw new HttpError(404, 'not_found', 'No such stock');
    return view;
  });
}
