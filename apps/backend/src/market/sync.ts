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

import { erc20Abi, type Address } from 'viem';

import { forget } from '../cache.js';
import { publicClient } from '../chain/client.js';
import { db, schema } from '../db/client.js';
import { env } from '../env.js';
import { getJson } from './fetch.js';
import type { TokenRecord } from './token.js';

/** Tokenized stocks and their feeds live on Base mainnet, whatever chain squads run on. */
export const MARKET_CHAIN_ID = 8453;

const TOKENS_API = 'https://api.coinbase.com/v1/tokenized-stocks';
const FEED_DIRECTORY = 'https://reference-data-directory.vercel.app/feeds-ethereum-mainnet-base-1.json';

export type Feed = {
  name?: string;
  proxyAddress?: string;
  docs?: { baseAsset?: string; assetClass?: string; productType?: string; attributeType?: string; marketHours?: string };
};

/**
 * Ticker -> Chainlink proxy for every Coinbase tokenized-equity price feed on Base, from the directory's
 * JSON. Skips the "(24/7)" variants: the regular feed is the one that matches Coinbase's published NAV.
 * Some entries are thinner than others: "Coinbase ANT / USD" has no `baseAsset`, `assetClass` or
 * `productType`, only `attributeType: equity_price` and US equity market hours, so the ticker then
 * comes from the name. Without this ANT was dropped (12 of the 13 listed tokens with a feed mapped).
 */
export function equityFeedMap(feeds: Feed[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const f of feeds) {
    if (!f.proxyAddress || !f.name?.startsWith('Coinbase ') || f.name.includes('24/7')) continue;
    const d = f.docs ?? {};
    const isEquityPrice =
      (/^equit/i.test(d.assetClass ?? '') && d.productType === 'Price') ||
      (d.attributeType === 'equity_price' && /^us_equities/i.test(d.marketHours ?? ''));
    if (!isEquityPrice) continue;
    const ticker = d.baseAsset ?? /^Coinbase ([A-Z0-9.]+)(?:\s*\/\s*USD)?$/i.exec(f.name.trim())?.[1];
    if (!ticker) continue;
    out.set(ticker.toUpperCase(), f.proxyAddress.toLowerCase());
  }
  return out;
}

async function equityFeeds() {
  return equityFeedMap(await getJson<Feed[]>(FEED_DIRECTORY));
}

export async function allTokens() {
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
    // Whole tokens; 0 means Coinbase has never minted it and nothing can be bought.
    totalSupply: t.total_supply != null ? String(t.total_supply) : null,
    multiplier: t.multiplier ?? 1,
    isin: t.isin ?? null,
    firstMintAt: t.first_mint_date ? new Date(t.first_mint_date) : null,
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
          totalSupply: sql`excluded.total_supply`,
          multiplier: sql`excluded.multiplier`,
          isin: sql`excluded.isin`,
          firstMintAt: sql`excluded.first_mint_at`,
          active: true,
        },
      });
  }

  // Anything Coinbase no longer lists stays in the table (squads may reference it) but stops showing.
  await db
    .update(schema.stocks)
    .set({ active: false })
    .where(and(eq(schema.stocks.chainId, MARKET_CHAIN_ID), notInArray(schema.stocks.address, rows.map((r) => r.address))));

  await syncTestStocks(rows).catch(() => undefined);

  await forget('stocks:list');
  return { stocks: rows.length, withFeed: rows.filter((r) => r.priceFeed).length };
}

/**
 * On the testnet, squads buy stand-in tokens (TESTNET_STOCKS, e.g. NVDAc) because the real stocks only
 * exist on Base mainnet. Each stand-in borrows its real stock's name, icon and Chainlink feed, so test
 * squads show the real company and positions are valued at the real price. The token's own decimals are
 * read from the testnet. These rows sit under the testnet chain id, which no market screen lists.
 */
async function syncTestStocks(market: { symbol: string; name: string; priceFeed: string | null; icon: string | null }[]) {
  if (env.SQUAD_CHAIN_ID === MARKET_CHAIN_ID || !env.TESTNET_STOCKS) return;
  const map = JSON.parse(env.TESTNET_STOCKS) as Record<string, string>;
  const bySymbol = new Map(market.map((m) => [m.symbol.toUpperCase(), m]));
  for (const [symbol, address] of Object.entries(map)) {
    const real = bySymbol.get(symbol.toUpperCase());
    if (!real) continue;
    const decimals = await publicClient.readContract({ address: address as Address, abi: erc20Abi, functionName: 'decimals' });
    const row = { symbol: real.symbol, name: real.name, decimals, priceFeed: real.priceFeed, icon: real.icon, active: true };
    await db
      .insert(schema.stocks)
      .values({ chainId: env.SQUAD_CHAIN_ID, address: address.toLowerCase(), ...row })
      .onConflictDoUpdate({ target: [schema.stocks.chainId, schema.stocks.address], set: row });
  }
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
