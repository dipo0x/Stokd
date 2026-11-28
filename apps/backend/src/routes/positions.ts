/**
 * What the signed-in wallet actually holds on Base: every Stokd-listed stock token in it, however it got there
 * (a squad, a direct buy, a transfer from a friend). The squad portfolio only counts filled squads; this counts
 * the chain.
 *
 * Balances: Alchemy (one call), else Moralis, else a plain balanceOf per listed token through our RPC.
 * Prices: Stokd's own chain first (Chainlink NAV, pool, last sale; market/prices.ts), then Moralis's or Alchemy's
 * USD price for display where ours has none. Cost and profit (average buy price, money put in, realised profit)
 * come from Moralis, worked out from the wallet's own trades; without it those fields are null and nothing guesses.
 */
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { erc20Abi, type Address } from 'viem';

import { requireAuth } from '../auth/session.js';
import { shared } from '../cache.js';
import { marketClient } from '../chain/market.js';
import { db, schema } from '../db/client.js';
import { log as rootLog } from '../env.js';
import { listPrices } from '../market/prices.js';
import { MARKET_CHAIN_ID } from '../market/sync.js';
import { alchemyOn, alchemyPrices, alchemyTokenBalances } from '../providers/alchemy.js';
import { moralisOn, moralisProfitability, moralisWalletTokens, type Profit } from '../providers/moralis.js';

const log = rootLog.child({ mod: 'positions' });

export type Position = {
  address: string;
  symbol: string;
  name: string;
  icon: string | null;
  decimals: number;
  /** Raw token units. */
  raw: string;
  /** Whole tokens. */
  shares: number;
  /** USD per token, or null when nobody prices it. */
  price: number | null;
  priceSource: 'chainlink' | 'pool' | 'nasdaq' | 'jupiter' | 'moralis' | 'alchemy' | null;
  value: number | null;
  /** From Moralis: average price paid per token, USD put in, profit already taken. Null without it. */
  avgBuy: number | null;
  invested: number | null;
  realized: number | null;
  /** value - shares x avgBuy, when both are known. */
  unrealized: number | null;
};

export type Positions = {
  positions: Position[];
  /** Sum of the priced positions. */
  total: number;
  /** Where the balances were read: shows in the app's footnote. Null when every source failed. */
  balancesFrom: 'alchemy' | 'moralis' | 'rpc' | null;
  /** 'moralis' when cost and profit are present. */
  profitFrom: 'moralis' | null;
};

type Listed = { address: string; symbol: string; name: string; icon: string | null; decimals: number; priceFeed: string | null; multiplier: number };

async function balances(owner: string, listed: Listed[]): Promise<{ held: Map<string, bigint>; from: Positions['balancesFrom']; moralisPrice: Map<string, number> }> {
  const moralisPrice = new Map<string, number>();
  const addrs = listed.map((l) => l.address);
  if (alchemyOn()) {
    try {
      return { held: await alchemyTokenBalances(owner, addrs), from: 'alchemy', moralisPrice };
    } catch (err) {
      log.warn({ err: (err as Error).message }, 'alchemy balances failed');
    }
  }
  if (moralisOn()) {
    try {
      const listedSet = new Set(addrs);
      const held = new Map<string, bigint>();
      for (const t of await moralisWalletTokens(owner)) {
        if (!listedSet.has(t.token)) continue;
        held.set(t.token, t.raw);
        if (t.usdPrice) moralisPrice.set(t.token, t.usdPrice);
      }
      return { held, from: 'moralis', moralisPrice };
    } catch (err) {
      log.warn({ err: (err as Error).message }, 'moralis balances failed');
    }
  }
  try {
    const res = await marketClient.multicall({
      contracts: addrs.map((a) => ({ address: a as Address, abi: erc20Abi, functionName: 'balanceOf', args: [owner as Address] }) as const),
      allowFailure: true,
    });
    const held = new Map<string, bigint>();
    res.forEach((r, i) => {
      if (r.status === 'success' && (r.result as bigint) > 0n) held.set(addrs[i]!, r.result as bigint);
    });
    return { held, from: 'rpc', moralisPrice };
  } catch (err) {
    log.warn({ err: (err as Error).message }, 'rpc balances failed');
    return { held: new Map(), from: null, moralisPrice };
  }
}

export async function loadPositions(wallet: string): Promise<Positions> {
  const owner = wallet.toLowerCase();
  const listed: Listed[] = (
    await db
      .select({
        address: schema.stocks.address,
        symbol: schema.stocks.symbol,
        name: schema.stocks.name,
        icon: schema.stocks.icon,
        decimals: schema.stocks.decimals,
        priceFeed: schema.stocks.priceFeed,
        multiplier: schema.stocks.multiplier,
      })
      .from(schema.stocks)
      .where(eq(schema.stocks.chainId, MARKET_CHAIN_ID))
  ).map((l) => ({ ...l, address: l.address.toLowerCase() }));

  const { held, from, moralisPrice } = await balances(owner, listed);
  const mine = listed.filter((l) => held.has(l.address));
  if (mine.length === 0) return { positions: [], total: 0, balancesFrom: from, profitFrom: null };

  const [ours, profit] = await Promise.all([
    listPrices(mine).catch(() => new Map<string, { value: string; source: Position['priceSource'] }>()),
    moralisOn() ? moralisProfitability(owner, mine.map((m) => m.address)).catch((err) => (log.warn({ err: (err as Error).message }, 'moralis profitability failed'), null)) : null,
  ]);
  // Display-only backup prices for whatever our own sources can't price.
  const unpriced = mine.filter((m) => !ours.has(m.address) && !moralisPrice.has(m.address)).map((m) => m.address);
  const fromAlchemy = unpriced.length && alchemyOn() ? await alchemyPrices(unpriced).catch(() => new Map<string, number>()) : new Map<string, number>();

  const positions = mine.map((m): Position => {
    const raw = held.get(m.address)!;
    const shares = Number(raw) / 10 ** m.decimals;
    const own = ours.get(m.address);
    const [price, priceSource]: [number | null, Position['priceSource']] = own
      ? [Number(own.value), own.source]
      : moralisPrice.has(m.address)
        ? [moralisPrice.get(m.address)!, 'moralis']
        : fromAlchemy.has(m.address)
          ? [fromAlchemy.get(m.address)!, 'alchemy']
          : [null, null];
    const value = price === null ? null : shares * price;
    const p: Profit | undefined = profit?.get(m.address);
    const avgBuy = p?.avgBuyUsd && p.avgBuyUsd > 0 ? p.avgBuyUsd : null;
    return {
      address: m.address,
      symbol: m.symbol.replace(/c$/, ''),
      name: m.name,
      icon: m.icon,
      decimals: m.decimals,
      raw: raw.toString(),
      shares,
      price,
      priceSource,
      value,
      avgBuy,
      invested: p?.investedUsd ?? null,
      realized: p?.realizedUsd ?? null,
      unrealized: value !== null && avgBuy !== null ? value - shares * avgBuy : null,
    };
  });
  positions.sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
  return {
    positions,
    total: positions.reduce((s, p) => s + (p.value ?? 0), 0),
    balancesFrom: from,
    profitFrom: profit && profit.size > 0 ? 'moralis' : null,
  };
}

export async function positionRoutes(app: FastifyInstance) {
  app.register(async (authed) => {
    authed.addHook('preHandler', requireAuth);
    // Cached briefly; the wallet webhooks drop it the moment something moves (market/walletWatch.ts).
    authed.get('/v1/me/positions', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) =>
      shared(`positions:${req.address.toLowerCase()}`, 30, () => loadPositions(req.address)),
    );
  });
}
