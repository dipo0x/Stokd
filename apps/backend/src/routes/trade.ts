/**
 * Trading on Base mainnet: where a stock can be bought, a quote, the wallet calls for a swap, and the
 * signed-in wallet's USDC and stock balances. Nothing here moves money; the person's wallet does.
 */
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { erc20Abi, type Address } from 'viem';
import { z } from 'zod';

import { requireAuth } from '../auth/session.js';
import { marketClient } from '../chain/market.js';
import { db, schema } from '../db/client.js';
import { addressParam, HttpError, parse, uintString } from '../http.js';
import { BASE_USDC, dexMarket, dexMarkets } from '../market/dex.js';
import { liveSeries } from '../market/live.js';
import { buildSwap, quoteSwap } from '../market/swap.js';
import { recentTrades } from '../market/trades.js';
import { MARKET_CHAIN_ID } from '../market/sync.js';

const params = z.object({ address: addressParam });
const swapQuery = z.object({
  side: z.enum(['buy', 'sell']),
  /** Base units of what is being spent: USDC (6) for a buy, the token for a sell. */
  amount: uintString,
  slippageBps: z.coerce.number().int().min(10).max(500).default(100),
});

async function stockRow(address: string) {
  const row = await db.query.stocks.findFirst({
    where: and(eq(schema.stocks.chainId, MARKET_CHAIN_ID), eq(schema.stocks.address, address)),
  });
  if (!row) throw new HttpError(404, 'not_found', 'No such stock');
  return row;
}

async function tradable(address: string) {
  const [row, market] = await Promise.all([stockRow(address), dexMarket(address)]);
  if (!market) throw new HttpError(409, 'not_tradable', 'This stock has no market on Base yet.');
  return { row, market };
}

export async function tradeRoutes(app: FastifyInstance) {
  // Which stocks can be bought right now, with the venue and depth.
  app.get('/v1/markets', async () => ({ markets: await dexMarkets() }));

  app.get('/v1/stocks/:address/market', { config: { rateLimit: { max: 240, timeWindow: '1 minute' } } }, async (req) => {
    const { address } = parse(params, req.params);
    return { market: await dexMarket(address) };
  });

  // Minute-by-minute price on Base, for the live chart. Moves while the US market is closed too.
  app.get('/v1/stocks/:address/live', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req) => {
    const { address } = parse(params, req.params);
    const market = await dexMarket(address);
    if (!market) return { dex: null, points: null, price: null };
    const live = await liveSeries(market.pair);
    return { dex: market.dex, ...live, updatedAt: new Date().toISOString() };
  });

  // Everyone's latest buys and sells of this stock on Base, newest first.
  app.get('/v1/stocks/:address/trades', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req) => {
    const { address } = parse(params, req.params);
    const market = await dexMarket(address);
    if (!market) return { dex: null, trades: [] };
    try {
      return { dex: market.dex, trades: await recentTrades(market.pair, address) };
    } catch (err) {
      req.log.warn({ err }, 'trades feed unavailable');
      return { dex: market.dex, trades: [] };
    }
  });

  // Each quote is a call to the swap router from this server's IP: unlimited, one caller could get all of
  // Stokd throttled there and stop every trade.
  app.get('/v1/stocks/:address/quote', { config: { rateLimit: { max: 90, timeWindow: '1 minute' } } }, async (req) => {
    const { address } = parse(params, req.params);
    const q = parse(swapQuery, req.query);
    const { row } = await tradable(address);
    const amountIn = BigInt(q.amount);
    if (amountIn <= 0n) throw new HttpError(400, 'invalid_request', 'Amount must be above zero');
    const { quote } = await quoteSwap({
      side: q.side,
      token: row.address as Address,
      tokenDecimals: row.decimals,
      amountIn,
      slippageBps: q.slippageBps,
    });
    return { quote };
  });

  app.register(async (authed) => {
    authed.addHook('preHandler', requireAuth);

    // The calls to hand the wallet: approve, then swap.
    authed.get('/v1/stocks/:address/swap', { config: { rateLimit: { max: 40, timeWindow: '1 minute' } } }, async (req) => {
      const { address } = parse(params, req.params);
      const q = parse(swapQuery, req.query);
      const { row } = await tradable(address);
      const amountIn = BigInt(q.amount);
      if (amountIn <= 0n) throw new HttpError(400, 'invalid_request', 'Amount must be above zero');
      return buildSwap({
        side: q.side,
        token: row.address as Address,
        tokenDecimals: row.decimals,
        amountIn,
        slippageBps: q.slippageBps,
        taker: req.address,
      });
    });

    // Cash and (optionally) one stock position, read live from Base mainnet.
    authed.get('/v1/me/wallet', async (req) => {
      const { stock } = parse(z.object({ stock: addressParam.optional() }), req.query);
      const [usdc, held] = await Promise.all([
        marketClient.readContract({ address: BASE_USDC, abi: erc20Abi, functionName: 'balanceOf', args: [req.address] }),
        stock
          ? marketClient.readContract({ address: stock as Address, abi: erc20Abi, functionName: 'balanceOf', args: [req.address] })
          : null,
      ]);
      return { address: req.address, usdc: usdc.toString(), stock: held === null ? null : held.toString() };
    });
  });
}
