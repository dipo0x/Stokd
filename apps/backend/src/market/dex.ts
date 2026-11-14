/**
 * Where each tokenized stock can actually be bought on Base: the deepest USDC pool for it, from
 * DexScreener (public, no key). A token with no pool is not tradable yet; the app says so instead of
 * showing a Buy button that cannot work.
 */
import { and, eq } from 'drizzle-orm';

import { shared } from '../cache.js';
import { db, schema } from '../db/client.js';
import { MARKET_CHAIN_ID } from './sync.js';

export const BASE_USDC = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
/** A pool thinner than this moves too much on even a small buy. */
const MIN_LIQUIDITY_USD = 1_000;

export type DexMarket = {
  /** "aerodrome", "uniswap", … as DexScreener names the venue. */
  dex: string;
  pair: string;
  liquidityUsd: number;
  /** Last traded price, USD per token. */
  priceUsd: number | null;
  volume24hUsd: number | null;
  change24hPct: number | null;
};

type Pair = {
  dexId: string;
  pairAddress: string;
  baseToken: { address: string };
  quoteToken: { address: string };
  priceUsd?: string;
  liquidity?: { usd?: number };
  volume?: { h24?: number };
  priceChange?: { h24?: number };
};

async function fetchChunk(addresses: string[]): Promise<Pair[]> {
  const res = await fetch(`https://api.dexscreener.com/tokens/v1/base/${addresses.join(',')}`, {
    headers: { 'user-agent': 'stokd-backend' },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`DexScreener ${res.status}`);
  return (await res.json()) as Pair[];
}

/** Every listed stock's best USDC market, keyed by lowercase token address. Cached for a minute. */
export function dexMarkets(): Promise<Record<string, DexMarket>> {
  return shared('dex:markets', 60, async () => {
    const rows = await db
      .select({ address: schema.stocks.address })
      .from(schema.stocks)
      .where(and(eq(schema.stocks.chainId, MARKET_CHAIN_ID), eq(schema.stocks.active, true)));
    const out: Record<string, DexMarket> = {};
    for (let i = 0; i < rows.length; i += 30) {
      const pairs = await fetchChunk(rows.slice(i, i + 30).map((r) => r.address));
      for (const p of pairs) {
        const token = p.baseToken.address.toLowerCase();
        if (p.quoteToken.address.toLowerCase() !== BASE_USDC) continue;
        const liquidityUsd = p.liquidity?.usd ?? 0;
        if (liquidityUsd < MIN_LIQUIDITY_USD || liquidityUsd <= (out[token]?.liquidityUsd ?? 0)) continue;
        out[token] = {
          dex: p.dexId,
          pair: p.pairAddress,
          liquidityUsd,
          priceUsd: p.priceUsd ? Number(p.priceUsd) : null,
          volume24hUsd: p.volume?.h24 ?? null,
          change24hPct: p.priceChange?.h24 ?? null,
        };
      }
    }
    return out;
  });
}

export async function dexMarket(address: string): Promise<DexMarket | null> {
  return (await dexMarkets())[address.toLowerCase()] ?? null;
}
