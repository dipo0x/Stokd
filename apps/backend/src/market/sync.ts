/**
 * Keeps the `stocks` table in step with the real market, with nothing hard-coded:
 *
 *   which stocks exist      Coinbase's public Tokenized Stocks API
 *   which have a price feed Chainlink's public feed directory for Base mainnet
 *
 * New listings appear, delisted ones are marked inactive, and a feed Chainlink adds tomorrow is
 * picked up on the next run. The API runs this at start and every few hours.
 */
import { sql } from 'drizzle-orm';
import { and, eq, notInArray } from 'drizzle-orm';

import { forget } from '../cache.js';
import { db, schema } from '../db/client.js';
import { getJson } from './fetch.js';
import type { TokenRecord } from './token.js';

/** Tokenized stocks and their feeds live on Base mainnet, whatever chain squads run on. */
export const MARKET_CHAIN_ID = 8453;

const TOKENS_API = 'https://api.coinbase.com/v1/tokenized-stocks';
const FEED_DIRECTORY = 'https://reference-data-directory.vercel.app/feeds-ethereum-mainnet-base-1.json';

type Feed = { name?: string; proxyAddress?: string; docs?: { baseAsset?: string; assetClass?: string; productType?: string } };

/**
 * Ticker -> Chainlink proxy for every Coinbase tokenized-equity price feed on Base. Skips the
 * "(24/7)" variants: the regular feed is the one that matches Coinbase's published NAV.
 */
async function equityFeeds() {
  const feeds = await getJson<Feed[]>(FEED_DIRECTORY);
  const out = new Map<string, string>();
  for (const f of feeds) {
    const ticker = f.docs?.baseAsset;
    if (!ticker || !f.proxyAddress) continue;
    if (!f.name?.startsWith('Coinbase ') || f.name.includes('24/7')) continue;
    if (!/^equit/i.test(f.docs?.assetClass ?? '') || f.docs?.productType !== 'Price') continue;
    out.set(ticker.toUpperCase(), f.proxyAddress.toLowerCase());
  }
  return out;
}

async function allTokens() {
  const tokens: TokenRecord[] = [];
  let page: string | undefined;
  do {
    const url = new URL(TOKENS_API);
    url.searchParams.set('page_size', '500');
    if (page) url.searchParams.set('page_token', page);
    const body = await getJson<{ tokens: TokenRecord[]; next_page_token?: string }>(url.toString());
    tokens.push(...body.tokens);
    page = body.next_page_token || undefined;
  } while (page);
  return tokens;
}

export async function syncStocks() {
  const [tokens, feeds] = await Promise.all([allTokens(), equityFeeds().catch(() => new Map<string, string>())]);
  if (tokens.length === 0) throw new Error('Tokenized Stocks API returned no tokens');

  const rows = tokens.map((t) => ({
    chainId: MARKET_CHAIN_ID,
    address: t.contract_address.toLowerCase(),
    symbol: t.symbol,
    name: t.name,
    decimals: t.decimals,
    priceFeed: feeds.get(t.symbol.replace(/c$/, '').toUpperCase()) ?? null,
    icon: t.icon_url ?? null,
    active: true,
  }));

  for (let i = 0; i < rows.length; i += 100) {
    await db
      .insert(schema.stocks)
      .values(rows.slice(i, i + 100))
      .onConflictDoUpdate({
        target: [schema.stocks.chainId, schema.stocks.address],
        set: {
          symbol: sql`excluded.symbol`,
          name: sql`excluded.name`,
          decimals: sql`excluded.decimals`,
          priceFeed: sql`excluded.price_feed`,
          icon: sql`excluded.icon`,
          active: true,
        },
      });
  }

  // Anything Coinbase no longer lists stays in the table (squads may reference it) but stops showing.
  await db
    .update(schema.stocks)
    .set({ active: false })
    .where(and(eq(schema.stocks.chainId, MARKET_CHAIN_ID), notInArray(schema.stocks.address, rows.map((r) => r.address))));

  await forget('stocks:list');
  return { stocks: rows.length, withFeed: rows.filter((r) => r.priceFeed).length };
}

const EVERY_MS = 6 * 60 * 60_000;

/** Runs the sync now and then every six hours. Failures are logged and retried on the next tick. */
export function scheduleStockSync(log: { info: (o: object, m: string) => void; error: (o: object, m: string) => void }) {
  const run = () =>
    syncStocks()
      .then((r) => log.info(r, 'stock list synced'))
      .catch((err) => log.error({ err }, 'stock sync failed'));
  run();
  const timer = setInterval(run, EVERY_MS);
  timer.unref();
  return () => clearInterval(timer);
}
