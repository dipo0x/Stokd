/**
 * Buying a stock that has no market on Base as another issuer's 1:1 backed token on Solana (equivalents/).
 *
 * Public
 *   GET  /v1/equivalents                         every passing equivalent, and Ondo's market state
 *   GET  /v1/equivalents/:mint                   one
 *   GET  /v1/equivalents/:mint/quote?amount=     price of a buy (placeholder addresses; never executable)
 * Signed in (every trade endpoint checks eligibility for its issuer's route first)
 *   GET  /v1/equivalents/:mint/buy?amount=       Relay route (xStocks, Backpack): checked Base calls
 *   POST /v1/equivalents/orders                  Relay route: record the order once the wallet has paid
 *   POST /v1/equivalents/:mint/ondo              Ondo route, step 1: Base calls that bridge USDC + the order row
 *   GET  /v1/me/equivalents/orders               the person's orders (all issuers), moved along first
 *   GET  /v1/me/equivalents/orders/:id           one
 *   GET  /v1/me/equivalents/orders/:id/swap      Ondo step 2: a fresh Jupiter transaction for the phone to sign
 *   POST /v1/me/equivalents/orders/:id/swap      Ondo step 3: the signed transaction, executed through Jupiter
 *   GET  /v1/me/equivalents/orders/:id/return    bring the order's USDC back to Base: a transaction to sign
 *   POST /v1/me/equivalents/orders/:id/return    ... and send it
 *   GET  /v1/me/equivalents/holdings             equivalents held at the linked Solana address
 *
 * The return endpoints are deliberately not gated on trading eligibility: they only move the person's own USDC
 * back to their own Base wallet, which must work for anyone, whatever their status is now.
 */
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';

import { requireAuth } from '../auth/session.js';
import { db, schema } from '../db/client.js';
import { allEquivalents, equivalentByMint, ondoMarket, type Equivalent } from '../equivalents/index.js';
import { equivalentHoldings } from '../equivalents/holdings.js';
import { ondoOrder, ondoReturnTx, ondoSubmitReturn, ondoSubmitSwap, ondoSwapTx, present, quoteOndo, refreshOndo, startOndo } from '../equivalents/ondo.js';
import { plausible, referenceCost } from '../equivalents/reference.js';
import { assertBuyingOpen, buyingState, sharesTrading } from '../market/session.js';
import { assertCanTrade } from '../geo/eligibility.js';
import { HttpError, parse, uintString } from '../http.js';
import { intentFor, rememberIntent } from '../xstocks/intents.js';
import { buildRelayBuy, ordersFor, QUOTE_ONLY_EVM, QUOTE_ONLY_SOL, relayQuote, relayStatus, summary } from '../xstocks/index.js';

const base58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const mintParam = z.object({ mint: z.string().regex(base58, 'not a Solana mint') });
const orderParam = z.object({ id: z.string().regex(/^0x[0-9a-fA-F]{64}$/) });
/** $1 to $10,000 of USDC, in base units. */
const usdcAmount = uintString.refine((v) => BigInt(v) >= 1_000_000n && BigInt(v) <= 10_000_000_000n, 'between $1 and $10,000');
const origin = z.enum(['phone', 'web']).default('phone');
const signedTx = z.string().min(100).max(4000).regex(/^[A-Za-z0-9+/=]+$/, 'not base64');

async function offered(mint: string): Promise<Equivalent> {
  const e = await equivalentByMint(mint);
  if (!e) throw new HttpError(404, 'not_found', 'That stock can’t be bought right now');
  return e;
}

async function me(req: FastifyRequest) {
  const user = await db.query.users.findFirst({ where: eq(schema.users.address, req.address) });
  if (!user) throw new HttpError(404, 'no_profile', 'Create a profile first');
  return user;
}

async function withSolana(req: FastifyRequest) {
  const user = await me(req);
  if (!user.solanaAddress) throw new HttpError(409, 'no_solana', 'Open the Stokd app once to set up where these stocks are kept');
  return { ...user, solanaAddress: user.solanaAddress };
}

/** Stokd's own valuation of a Relay quote's output (reference price x shares per token), when it has one. */
const fairFor = (e: Equivalent) => async (amountOut: string) =>
  (await referenceCost({ ticker: e.ticker, isin: e.isin, mint: e.mint, decimals: e.decimals, rawOut: amountOut, usdIn: 1 }))?.valueUsd ?? null;

export async function equivalentRoutes(app: FastifyInstance) {
  app.get('/v1/equivalents', async () => ({ equivalents: await allEquivalents(), ondo: await ondoMarket() }));

  app.get('/v1/equivalents/:mint', async (req) => {
    const { mint } = parse(mintParam, req.params);
    return { equivalent: await offered(mint), ondo: await ondoMarket() };
  });

  app.get('/v1/equivalents/:mint/quote', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
    const { mint } = parse(mintParam, req.params);
    const { amount } = parse(z.object({ amount: usdcAmount }), req.query);
    const e = await offered(mint);
    if (e.route === 'ondo') {
      const { quote } = await quoteOndo(mint, amount);
      return { equivalent: e, quote: { ...quote, marketClosed: !sharesTrading(), ...buyingState() } };
    }
    const q = summary(await relayQuote(QUOTE_ONLY_EVM, QUOTE_ONLY_SOL, mint, amount));
    const fair = await fairFor(e)(q.amountOut).catch(() => null);
    const usdIn = Number(amount) / 1e6;
    if (fair != null && plausible(((usdIn - fair) / usdIn) * 100)) {
      q.valueOutUsd = Math.round(fair * 100) / 100;
      q.costPct = Math.round(((Number(amount) / 1e6 - fair) / (Number(amount) / 1e6)) * 10_000) / 100;
    }
    return { equivalent: e, quote: { ...q, marketClosed: !sharesTrading(), ...buyingState() } };
  });

  app.register(async (authed) => {
    authed.addHook('preHandler', requireAuth);

    // Relay route: the wallet calls. The token goes to the person's linked Solana address, never anywhere else.
    authed.get('/v1/equivalents/:mint/buy', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
      const { mint } = parse(mintParam, req.params);
      const { amount } = parse(z.object({ amount: usdcAmount }), req.query);
      const e = await offered(mint);
      if (e.route !== 'relay') throw new HttpError(409, 'wrong_route', 'This stock is bought in two steps: use the Ondo order');
      await assertCanTrade(req, e.issuer);
      assertBuyingOpen();
      const user = await withSolana(req);
      const built = await buildRelayBuy(req.address, user.solanaAddress, mint, amount, e.symbol, fairFor(e));
      // Only a request id handed out here, to this account, can be recorded as this account's order.
      await rememberIntent(user.id, built.requestId, mint, amount);
      return { ...built, equivalent: e, recipient: user.solanaAddress };
    });

    // Relay route: called once the wallet has sent the buy, so the order is kept with its issuer and route.
    authed.post('/v1/equivalents/orders', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
      const body = parse(z.object({ requestId: orderParam.shape.id, mint: mintParam.shape.mint, amountIn: usdcAmount, amountOut: uintString.optional(), origin }), req.body);
      const e = await offered(body.mint);
      if (e.route !== 'relay') throw new HttpError(409, 'wrong_route', 'Ondo orders are recorded when they start');
      await assertCanTrade(req, e.issuer);
      const user = await me(req);
      // The mint and the amount are what this server quoted for this account, never what the client says now.
      const intent = await intentFor(user.id, body.requestId);
      if (intent.mint !== body.mint) throw new HttpError(409, 'unknown_order', 'This order was for another stock');
      const status = await relayStatus(body.requestId).catch(() => ({ status: 'pending', baseTx: null, solanaTx: null }));
      await db
        .insert(schema.xstockOrders)
        .values({
          requestId: body.requestId.toLowerCase(),
          userId: user.id,
          symbol: e.ticker,
          mint: intent.mint,
          amountIn: intent.amountIn,
          amountOut: body.amountOut ?? null,
          route: 'relay',
          issuer: e.issuer,
          origin: body.origin,
          ...status,
        })
        .onConflictDoNothing();
      return reply.code(201).send({ requestId: body.requestId.toLowerCase(), ...status });
    });

    // Ondo route, step 1.
    authed.post('/v1/equivalents/:mint/ondo', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
      await assertCanTrade(req, 'ondo');
      assertBuyingOpen();
      const { mint } = parse(mintParam, req.params);
      const body = parse(z.object({ amount: usdcAmount, origin }), req.body);
      const user = await withSolana(req);
      return reply.code(201).send(await startOndo({ id: user.id, address: req.address, solanaAddress: user.solanaAddress }, mint, body.amount, body.origin));
    });

    authed.get('/v1/me/equivalents/orders', async (req) => {
      const { pending } = parse(z.object({ pending: z.enum(['1', 'true']).optional() }), req.query);
      const user = await me(req);
      // Relay orders are refreshed by ordersFor; Ondo orders by their own two-leg logic.
      const rows = await ordersFor(user.id);
      await Promise.all(rows.filter((r) => r.route === 'ondo' && ['bridging', 'swapping', 'returning'].includes(r.stage ?? '')).map((r) => refreshOndo(r)));
      const orders = rows.map(present);
      return { orders: pending ? orders.filter((o) => o.needsPhone) : orders };
    });

    authed.get('/v1/me/equivalents/orders/:id', async (req) => {
      const { id } = parse(orderParam, req.params);
      const user = await me(req);
      const row = await db.query.xstockOrders.findFirst({ where: and(eq(schema.xstockOrders.requestId, id.toLowerCase()), eq(schema.xstockOrders.userId, user.id)) });
      if (!row) throw new HttpError(404, 'not_found', 'No such order');
      return { order: row.route === 'ondo' ? await ondoOrder(user.id, id) : present(row) };
    });

    authed.get('/v1/me/equivalents/orders/:id/swap', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
      await assertCanTrade(req, 'ondo');
      const { id } = parse(orderParam, req.params);
      const user = await withSolana(req);
      return ondoSwapTx({ id: user.id, solanaAddress: user.solanaAddress }, id);
    });

    authed.post('/v1/me/equivalents/orders/:id/swap', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
      await assertCanTrade(req, 'ondo');
      const { id } = parse(orderParam, req.params);
      const body = parse(z.object({ signedTransaction: signedTx, jupiterRequestId: z.string().min(8).max(100) }), req.body);
      const user = await withSolana(req);
      return ondoSubmitSwap({ id: user.id, solanaAddress: user.solanaAddress }, id, body);
    });

    authed.get('/v1/me/equivalents/orders/:id/return', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
      const { id } = parse(orderParam, req.params);
      const user = await withSolana(req);
      return ondoReturnTx({ id: user.id, address: req.address, solanaAddress: user.solanaAddress }, id);
    });

    authed.post('/v1/me/equivalents/orders/:id/return', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
      const { id } = parse(orderParam, req.params);
      const body = parse(z.object({ signedTransaction: signedTx }), req.body);
      const user = await withSolana(req);
      return { order: await ondoSubmitReturn({ id: user.id, solanaAddress: user.solanaAddress }, id, body.signedTransaction) };
    });

    authed.get('/v1/me/equivalents/holdings', async (req) => {
      const user = await me(req);
      return { solana: user.solanaAddress ?? null, holdings: user.solanaAddress ? await equivalentHoldings(user.solanaAddress) : [] };
    });
  });
}
