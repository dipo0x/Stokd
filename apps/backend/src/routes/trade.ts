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
import { assertCanTrade } from '../geo/eligibility.js';
import { addressParam, HttpError, parse, uintString } from '../http.js';
import { BASE_USDC, dexMarket } from '../market/dex.js';
import { liveSeries } from '../market/live.js';
import { baseRoute, baseRoutes, independentReference } from '../market/routable.js';
import { impactVsReference, impliedUsdPerToken, TRADE_MAX_WORSE } from '../market/routeCheck.js';
import { buildSwap, quoteSwap, type Quote } from '../market/swap.js';
import { assertBuyingOpen, buyingState, marketState, sharesTrading } from '../market/session.js';
import { recentTrades } from '../market/trades.js';
import { MARKET_CHAIN_ID } from '../market/sync.js';

const params = z.object({ address: addressParam });
const swapQuery = z.object({
  side: z.enum(['buy', 'sell']),
  /** Base units of what is being spent: USDC (6) for a buy, the token for a sell. */
  amount: uintString,
  slippageBps: z.coerce.number().int().min(10).max(500).default(100),
  /** Price through one router only: a sponsor's allowance buys through Velora (its contract pins that router). */
  router: z.enum(['velora', 'kyber']).optional(),
});

async function stockRow(address: string) {
  const row = await db.query.stocks.findFirst({
    where: and(eq(schema.stocks.chainId, MARKET_CHAIN_ID), eq(schema.stocks.address, address)),
  });
  if (!row) throw new HttpError(404, 'not_found', 'No such stock');
  return row;
}

/** A stock that can be traded on Base now: a router passed the route scan's price check (market/routable.ts). */
async function tradable(address: string) {
  const [row, route] = await Promise.all([stockRow(address), baseRoute(address)]);
  if (!route) throw new HttpError(409, 'not_tradable', 'This stock has no market on Base yet.');
  // Only the routers that passed the price check; before the first scan has finished, any router.
  return { row, route, routers: route.via.length ? route.via : undefined };
}

/**
 * A quote judged against Stokd's own price for the token, never the router's USD figures: KyberSwap's
 * impact comes from it, and a price far worse than fair value (a thin route "filling" a big order) is refused.
 */
async function judged(row: { address: string; symbol: string; decimals: number; priceFeed: string | null; multiplier: number }, quote: Quote): Promise<Quote> {
  // A slow price source must not hold the trade: without a reference the quote stands as the router gave it.
  const reference = await Promise.race([independentReference(row), new Promise<null>((r) => setTimeout(() => r(null), 5_000))]).catch(() => null);
  const impact = impactVsReference(impliedUsdPerToken(quote, row.decimals), quote.side, reference);
  if (impact != null && impact < -TRADE_MAX_WORSE * 100) {
    throw new HttpError(422, 'price_off', 'This amount would trade far from the stock’s price. Try a smaller one.');
  }
  // A buy quote says when buying is paused, so the app can say so before anyone presses Buy.
  const state = { marketClosed: !sharesTrading(), ...(quote.side === 'buy' ? buyingState() : {}) };
  return quote.router === 'kyber' || quote.priceImpactPct == null ? { ...quote, priceImpactPct: impact, ...state } : { ...quote, ...state };
}

export async function tradeRoutes(app: FastifyInstance) {
  // Which stocks can be bought right now, with the venue and depth.
  // Whether Stokd is taking buys right now (it isn't over a weekend or US market holiday), so apps can say so
  // before asking for a quote. The same for every stock; the clock decides, and it changes at most hourly.
  // `market` says where US shares are in their week (regular, pre, after, overnight, weekend, holiday), for the
  // label next to every stock's price.
  app.get('/v1/buying', async () => ({ ...buyingState(), market: marketState() }));

  app.get('/v1/markets', async () => ({ markets: await baseRoutes() }));

  app.get('/v1/stocks/:address/market', { config: { rateLimit: { max: 240, timeWindow: '1 minute' } } }, async (req) => {
    const { address } = parse(params, req.params);
    // `market` is the deepest DexScreener pool (the pool card, live chart); `route` is whether and how it trades.
    const [market, route] = await Promise.all([dexMarket(address), baseRoute(address)]);
    return { market, route };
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
    const { row, routers } = await tradable(address);
    const amountIn = BigInt(q.amount);
    if (amountIn <= 0n) throw new HttpError(400, 'invalid_request', 'Amount must be above zero');
    const { quote } = await quoteSwap({
      side: q.side,
      token: row.address as Address,
      tokenDecimals: row.decimals,
      amountIn,
      slippageBps: q.slippageBps,
      routers: q.router ? [q.router] : routers,
    });
    return { quote: await judged(row, quote) };
  });

  app.register(async (authed) => {
    authed.addHook('preHandler', requireAuth);

    // The calls to hand the wallet: approve, then swap.
    authed.get('/v1/stocks/:address/swap', { config: { rateLimit: { max: 40, timeWindow: '1 minute' } } }, async (req) => {
      await assertCanTrade(req, 'base');
      const { address } = parse(params, req.params);
      const q = parse(swapQuery, req.query);
      if (q.side === 'buy') assertBuyingOpen();
      const { row, routers } = await tradable(address);
      const amountIn = BigInt(q.amount);
      if (amountIn <= 0n) throw new HttpError(400, 'invalid_request', 'Amount must be above zero');
      const built = await buildSwap({
        side: q.side,
        token: row.address as Address,
        tokenDecimals: row.decimals,
        amountIn,
        slippageBps: q.slippageBps,
        taker: req.address,
        routers,
      });
      return { ...built, quote: await judged(row, built.quote) };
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
