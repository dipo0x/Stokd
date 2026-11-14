/**
 * The stock page: everything public about one tokenized stock, from real sources only.
 *
 *   Token facts, NAV, supply, multiplier  Coinbase Tokenized Stocks API
 *   Price and chart                       Chainlink NAV feed on Base mainnet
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
import { MARKET_CHAIN_ID } from '../market/sync.js';
import { tokenInfo } from '../market/token.js';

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

export async function marketRoutes(app: FastifyInstance) {
  app.get('/v1/stocks/:address/chart', async (req) => {
    const { address } = parse(z.object({ address: addressParam }), req.params);
    const { range } = parse(z.object({ range: z.enum(['1D', '1W', '1M', 'ALL']).default('1D') }), req.query);
    const row = await stockRow(address);
    if (!row.priceFeed) return { range, points: null, summary: null };
    const points = await readHistory(row.priceFeed as Address, RANGES[range as Range], range === '1D' ? 96 : 120);
    return { range, points, summary: summarize(points) };
  });

  app.get('/v1/stocks/:address/detail', async (req) => {
    const { address } = parse(z.object({ address: addressParam }), req.params);
    // The whole page for a minute: its parts keep their own, longer lifetimes underneath.
    // A page whose price feed gave no chart is most likely a failed read: keep it only briefly.
    // Likewise a page missing its company facts or token record: a source failed, so look again in seconds.
    // (v2: drops pages cached by older code while those sources were failing.)
    return shared(`stock:detail:v2:${address.toLowerCase()}`, (v: { quote: { hasFeed: boolean } | null; chart: { points: unknown }; company: unknown; token: unknown }) => (v.quote?.hasFeed && !v.chart.points ? 10 : !v.token || !v.company ? 5 : 60), async () => {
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

      // The token tracks the share times a multiplier (reinvested dividends etc.), so the share
      // price is NAV / multiplier. Market cap and ratios are about the company, so they use that.
      const multiplier = t?.multiplier ?? 1;
      const navValue = n?.value ?? t?.nav_price ?? null;
      const sharePrice = navValue != null ? navValue / multiplier : null;
      const shares = f?.sharesOutstanding?.value ?? null;
      const eps = f?.ttm.eps ?? null;

      return {
        stock: { address: row.address, symbol: row.symbol, name: row.name, decimals: row.decimals, icon: row.icon },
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
        chart: { range: '1D', points: settled(day) },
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
  });
}
