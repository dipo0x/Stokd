import { ed25519 } from '@noble/curves/ed25519';
import { base58 } from '@scure/base';
import { and, eq, isNull, ne } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { requireAuth } from '../auth/session.js';
import { intentFor, rememberIntent } from '../xstocks/intents.js';
import { db, schema } from '../db/client.js';
import { assertCanTrade } from '../geo/eligibility.js';
import { assertBuyingOpen } from '../market/session.js';
import { HttpError, parse, uintString } from '../http.js';
import { alertAccount } from '../security/alerts.js';
import { requestMeta } from '../security/device.js';
import { recordSecurityEvent } from '../security/events.js';
import { withReceipts } from '../receipts/index.js';
import { buildBuy, holdings, listXStocks, ordersFor, quoteBuy, relayStatus, xstockByMint } from '../xstocks/index.js';

const mintParam = z.object({ mint: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, 'not a Solana mint') });
/** $1 to $10,000 of USDC, in base units. */
const usdcAmount = uintString.refine((v) => BigInt(v) >= 1_000_000n && BigInt(v) <= 10_000_000_000n, 'between $1 and $10,000');
const solanaAddress = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, 'not a Solana address');

/** What the person's Solana key signs to link itself to their Stokd account. Names both addresses. */
export const linkMessage = (solana: string, wallet: string) =>
  `Stokd: link Solana wallet ${solana} to Base wallet ${wallet.toLowerCase()}`;

/** What the linked Solana key signs to let deliveries move to another address. Names all three. */
export const relinkMessage = (from: string, to: string, wallet: string) =>
  `Stokd: move deliveries for Base wallet ${wallet.toLowerCase()} from Solana wallet ${from} to ${to}`;

/** A Solana signature, hex or base58. */
const solanaSignature = z.string().min(64).max(200);

/** True when `signature` is the key of Solana address `address` signing `message`. */
function signedBy(address: string, signature: string, message: string): boolean {
  try {
    const pub = base58.decode(address);
    const sig = /^[0-9a-f]+$/i.test(signature) ? Buffer.from(signature, 'hex') : base58.decode(signature);
    return pub.length === 32 && sig.length === 64 && ed25519.verify(sig, new TextEncoder().encode(message), pub);
  } catch {
    return false;
  }
}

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

    // Link the person's Solana address, proven by a signature from its key over linkMessage. Once one is linked,
    // a session alone can't move deliveries elsewhere: switching to another address also needs the linked key's
    // signature over relinkMessage. The app derives both keys from the same 12 words, so it never has to.
    authed.put('/v1/me/solana', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
      const body = parse(
        z.object({ address: solanaAddress, signature: solanaSignature, previousSignature: solanaSignature.optional() }),
        req.body,
      );
      const user = await me(req.address);
      if (!signedBy(body.address, body.signature, linkMessage(body.address, req.address))) {
        throw new HttpError(401, 'bad_signature', 'That signature doesn’t match the Solana address');
      }
      const previous = user.solanaAddress;
      if (previous === body.address) return { address: body.address };
      if (previous) {
        if (!body.previousSignature) {
          throw new HttpError(409, 'solana_linked', 'Another Solana address is already linked. Sign with it to switch.');
        }
        if (!signedBy(previous, body.previousSignature, relinkMessage(previous, body.address, req.address))) {
          throw new HttpError(401, 'bad_signature', 'That signature doesn’t match the Solana address linked now');
        }
      }
      const taken = await db.query.users.findFirst({
        where: and(eq(schema.users.solanaAddress, body.address), ne(schema.users.id, user.id)),
        columns: { id: true },
      });
      if (taken) throw new HttpError(409, 'solana_taken', 'That Solana address is linked to another account');
      // Only from the address checked above: two switches at once can't both win.
      const moved = await db
        .update(schema.users)
        .set({ solanaAddress: body.address, updatedAt: new Date() })
        .where(and(eq(schema.users.id, user.id), previous ? eq(schema.users.solanaAddress, previous) : isNull(schema.users.solanaAddress)))
        .returning({ id: schema.users.id });
      if (moved.length === 0) throw new HttpError(409, 'solana_changed', 'The linked Solana address just changed. Try again.');
      // Logged and alerted, first link included: an account with none linked yet (a website-only user) is exactly
      // where a stolen session could point future deliveries at the thief's own key.
      const kind = previous ? 'solana_changed' : 'solana_linked';
      const meta = requestMeta(req);
      await recordSecurityEvent(req.address, kind, meta, body.address);
      alertAccount(req.address, kind, meta, `${user.id}:${body.address}`, body.address);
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
