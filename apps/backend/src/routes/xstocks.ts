import { ed25519 } from '@noble/curves/ed25519';
import { base58 } from '@scure/base';
import { and, eq, ne } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { requireAuth } from '../auth/session.js';
import { intentFor, rememberIntent } from '../xstocks/intents.js';
import { db, schema } from '../db/client.js';
import { assertCanTrade } from '../geo/eligibility.js';
import { assertBuyingOpen } from '../market/session.js';
import { HttpError, parse, uintString } from '../http.js';
import { withReceipts } from '../receipts/index.js';
import { buildBuy, holdings, listXStocks, ordersFor, quoteBuy, relayStatus, xstockByMint } from '../xstocks/index.js';

const mintParam = z.object({ mint: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, 'not a Solana mint') });
/** $1 to $10,000 of USDC, in base units. */
const usdcAmount = uintString.refine((v) => BigInt(v) >= 1_000_000n && BigInt(v) <= 10_000_000_000n, 'between $1 and $10,000');
const solanaAddress = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, 'not a Solana address');

/** What the person's Solana key signs to link itself to their Stokd account. Names both addresses. */
export const linkMessage = (solana: string, wallet: string) =>
  `Stokd: link Solana wallet ${solana} to Base wallet ${wallet.toLowerCase()}`;

async function me(address: string) {
  const user = await db.query.users.findFirst({ where: eq(schema.users.address, address) });
  if (!user) throw new HttpError(404, 'no_profile', 'Create a profile first');
  return user;
}

/**
 * Stocks that aren't on Base: the list and prices are public; linking a Solana address, buying, orders and
 * holdings need sign-in. See xstocks/index.ts for how a buy works.
 */
export async function xstockRoutes(app: FastifyInstance) {
  app.get('/v1/xstocks', async () => ({ stocks: await listXStocks() }));

  app.get('/v1/xstocks/:mint/quote', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
    const { mint } = parse(mintParam, req.params);
    const { amount } = parse(z.object({ amount: usdcAmount }), req.query);
    return { stock: await xstockByMint(mint), quote: await quoteBuy(mint, amount) };
  });

  app.register(async (authed) => {
    authed.addHook('preHandler', requireAuth);

    authed.get('/v1/me/solana', async (req) => ({ address: (await me(req.address)).solanaAddress ?? null }));

    // Link the person's Solana address, proven by a signature from its key over linkMessage.
    authed.put('/v1/me/solana', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
      const body = parse(z.object({ address: solanaAddress, signature: z.string().min(64).max(200) }), req.body);
      const user = await me(req.address);
      let ok = false;
      try {
        const pub = base58.decode(body.address);
        const sig = /^[0-9a-f]+$/i.test(body.signature) ? Buffer.from(body.signature, 'hex') : base58.decode(body.signature);
        ok = pub.length === 32 && sig.length === 64 && ed25519.verify(sig, new TextEncoder().encode(linkMessage(body.address, req.address)), pub);
      } catch {
        ok = false;
      }
      if (!ok) throw new HttpError(401, 'bad_signature', 'That signature doesn’t match the Solana address');
      const taken = await db.query.users.findFirst({
        where: and(eq(schema.users.solanaAddress, body.address), ne(schema.users.id, user.id)),
        columns: { id: true },
      });
      if (taken) throw new HttpError(409, 'solana_taken', 'That Solana address is linked to another account');
      await db.update(schema.users).set({ solanaAddress: body.address, updatedAt: new Date() }).where(eq(schema.users.id, user.id));
      return { address: body.address };
    });

    // The wallet calls for a buy. The stock goes to the person's linked Solana address, never anywhere else.
    authed.get('/v1/xstocks/:mint/buy', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
      await assertCanTrade(req, 'xstocks');
      assertBuyingOpen();
      const { mint } = parse(mintParam, req.params);
      const { amount } = parse(z.object({ amount: usdcAmount }), req.query);
      const user = await me(req.address);
      if (!user.solanaAddress) throw new HttpError(409, 'no_solana', 'Open the Stokd app once to set up where these stocks are kept');
      const built = await buildBuy(req.address, user.solanaAddress, mint, amount);
      // Only a request id handed out here, to this account, can be recorded as this account's order.
      await rememberIntent(user.id, built.requestId, mint, amount);
      return { ...built, recipient: user.solanaAddress };
    });

    // Called once the wallet has sent the buy, so the order shows in the person's history with both transactions.
    authed.post('/v1/xstocks/orders', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
      await assertCanTrade(req, 'xstocks');
      const body = parse(
        z.object({ requestId: z.string().regex(/^0x[0-9a-fA-F]{64}$/), mint: mintParam.shape.mint, amountIn: usdcAmount, amountOut: uintString.optional() }),
        req.body,
      );
      const user = await me(req.address);
      // The mint and the amount are what this server quoted for this account, never what the client says now.
      const intent = await intentFor(user.id, body.requestId);
      if (intent.mint !== body.mint) throw new HttpError(409, 'unknown_order', 'This order was for another stock');
      const stock = await xstockByMint(intent.mint);
      const status = await relayStatus(body.requestId).catch(() => ({ status: 'pending', baseTx: null, solanaTx: null }));
      await db
        .insert(schema.xstockOrders)
        .values({ requestId: body.requestId.toLowerCase(), userId: user.id, symbol: stock.symbol, mint: intent.mint, amountIn: intent.amountIn, amountOut: body.amountOut ?? null, ...status })
        .onConflictDoNothing();
      return reply.code(201).send({ requestId: body.requestId.toLowerCase(), ...status });
    });

    authed.get('/v1/me/xstocks/orders', async (req) => ({ orders: await withReceipts(await ordersFor((await me(req.address)).id)) }));

    authed.get('/v1/me/xstocks/holdings', async (req) => {
      const user = await me(req.address);
      return { solana: user.solanaAddress ?? null, holdings: user.solanaAddress ? await holdings(user.solanaAddress) : [] };
    });
  });
}
