/**
 * Buying an Ondo stock token on Solana, paid in USDC on Base. Two signatures, never custody:
 *
 *   1. bridging            The person's Base wallet pays: Relay bridges their USDC to their own Solana address
 *                          (calls checked exactly like every Relay buy). Started from the phone or the website.
 *   2. awaiting_signature  Relay delivered the USDC. Their phone fetches a fresh Jupiter order (JupiterZ RFQ, the
 *                          market maker pays the Solana fees) for exactly that USDC and signs it with the Solana key
 *                          made from their 12 words. A web-started order waits here for the linked phone.
 *   3. swapping -> done    Stokd checks the signed transaction is the one it handed out and signed by their key,
 *                          and passes it to Jupiter's /execute. RFQ quotes live seconds: an expired one goes back
 *                          to awaiting_signature for a fresh quote.
 *   failed                 The swap was refused. The USDC is still at their Solana address: try again, or
 *   returning -> returned  bring it back to Base (a Relay deposit their Solana key signs; needs a little SOL for
 *                          the network fee, since nobody else pays it).
 *
 * Order rows live in xstock_orders (route 'ondo'). `status` is the order's outcome for every other reader
 * (activity, receipts): pending until the stock is delivered (success), or the USDC is back on Base (refund).
 * The bridge's own Relay status and transactions are kept in `jupiter.bridge`, never in solanaTx: solanaTx is
 * the delivery of the stock itself.
 */
import { createHash } from 'node:crypto';

import { ed25519 } from '@noble/curves/ed25519';
import { base58 } from '@scure/base';
import { and, desc, eq, inArray, lt } from 'drizzle-orm';

import { shared } from '../cache.js';
import { db, schema } from '../db/client.js';
import { log as rootLog } from '../env.js';
import { HttpError } from '../http.js';
import { BASE_USDC } from '../market/dex.js';
import { MARKET_CHAIN_ID } from '../market/sync.js';
import { notifyUsers } from '../push/expo.js';
import { json, maxCostPct, QUOTE_ONLY_EVM, QUOTE_ONLY_SOL, relayCalls, relayHeaders, relayQuoteFor, relayStatus, SOLANA_CHAIN_ID, summary } from '../xstocks/index.js';
import { equivalentByMint, noteOndoMarket, ondoMarket, ondoOpenOffHours, type Equivalent } from './index.js';
import { asHttp, executeOutcome, jupiterExecute, jupiterOrder, JupiterError, SOLANA_USDC, type JupOrder } from './jupiter.js';
import { coinbaseRows, costPct, fairValue, plausible, rowFor, shareReference, sharesPerToken } from './reference.js';
import { latestBlockhash, sendTransaction, signatureStatus, solBalance, tokenBalance } from './solana.js';
import { compileLegacy, parseTransaction, signerIndex, type Instruction } from './solanaTx.js';

const log = rootLog.child({ mod: 'ondo' });
const { xstockOrders } = schema;

export type Stage = 'bridging' | 'awaiting_signature' | 'swapping' | 'done' | 'failed' | 'returning' | 'returned';
type Row = typeof xstockOrders.$inferSelect;

/** Everything about the two legs that isn't a column, in xstock_orders.jupiter. */
export type OndoLegs = {
  recipient: string;
  /** USDC (6 dp) Relay quoted to arrive on Solana. */
  bridgedUsdc: string;
  bridge?: { status: string; baseTx: string | null; solanaTx: string | null };
  /** The Jupiter order handed to the phone last: its transaction's message hash is checked on the way back. */
  pending?: { requestId: string; messageHash: string; inAmount: string; outAmount: string; router: string; at: string };
  executed?: { signature: string | null; inAmount: string | null; outAmount: string | null; at: string };
  /** Copies of `executed` for readers of the documented shape (receipts): the Jupiter request and the swap signature. */
  requestId?: string;
  inAmount?: string | null;
  outAmount?: string | null;
  signature?: string | null;
  error?: { code: string; message: string; at: string };
  return?: { requestId: string; messageHash: string; amount: string; at: string; solanaTx?: string; baseTx?: string | null };
};

const legs = (r: Row) => (r.jupiter ?? {}) as OndoLegs;
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const nowIso = () => new Date().toISOString();

async function ondoEquivalent(mint: string): Promise<Equivalent> {
  const e = await equivalentByMint(mint);
  if (!e || e.issuer !== 'ondo') throw new HttpError(404, 'not_found', 'That stock can’t be bought right now');
  return e;
}

/**
 * Refuses outside Ondo's hours, unless this token is trading off-hours: before paying, a fresh passing quote
 * from the last check (`ondoOpenOffHours`); for the swap after paying (`afterPaying`), Jupiter's live answer
 * decides, so USDC that already arrived is never held back by a stale flag.
 */
async function assertOpen(mint: string, afterPaying = false) {
  const m = await ondoMarket();
  if (!m.open && m.source === 'schedule' && (afterPaying || (await ondoOpenOffHours(mint)))) return;
  if (!m.open) {
    throw new HttpError(409, 'market_closed', 'Ondo stocks trade Sunday 8pm to Friday 8pm New York time. Try again when the market opens.', { opensAt: m.opensAt });
  }
}

/** Stokd's value of `rawOut` tokens and the all-in cost of `usdIn` dollars for them (null: can't be valued). */
async function valueOf(e: Equivalent, rawOut: string, usdIn: number) {
  const row = rowFor(await coinbaseRows(), e);
  const share = row ? await shareReference(row) : null;
  const spt = (await sharesPerToken([e.mint]))[e.mint] ?? e.sharesPerToken;
  // Only Stokd's own reference: Jupiter's listed price for RFQ-only Ondo tokens can be far off (reference.ts).
  const v = spt == null || !share ? null : fairValue({ rawOut, decimals: e.decimals, sharesPerToken: spt, share, venueUsdPerShare: null });
  if (!v) return null;
  const cost = costPct(usdIn, v.usd);
  return plausible(cost) ? { valueOutUsd: Math.round(v.usd * 100) / 100, costPct: cost, source: v.source } : null;
}

export type OndoQuote = {
  amountIn: string;
  /** USDC expected on Solana after the bridge. */
  bridgedUsdc: string;
  /** Ondo token base units expected. */
  amountOut: string;
  valueOutUsd: number | null;
  costPct: number | null;
  feesUsd: number;
  seconds: number | null;
  router: string;
};

/** Bridge quote plus Jupiter quote for `amount` USDC (6 dp). `taker` is the person's Solana address when known. */
export async function quoteOndo(mint: string, amount: string, who?: { wallet: string; solana: string }) {
  const e = await ondoEquivalent(mint);
  await assertOpen(mint);
  const bridge = await relayQuoteFor({
    user: who?.wallet ?? QUOTE_ONLY_EVM,
    recipient: who?.solana ?? QUOTE_ONLY_SOL,
    originChainId: MARKET_CHAIN_ID,
    destinationChainId: SOLANA_CHAIN_ID,
    originCurrency: BASE_USDC,
    destinationCurrency: SOLANA_USDC,
    amount,
  });
  const b = summary(bridge);
  const ask = (taker?: string) => jupiterOrder({ inputMint: SOLANA_USDC, outputMint: mint, amount: b.amountOut, taker, lite: !taker });
  let order: JupOrder;
  try {
    // For the person's own address when known (the USDC isn't there yet, so this is a price, not a transaction);
    // a market maker that won't quote an empty wallet falls back to a plain price.
    order = await ask(who?.solana).catch((err: unknown) => {
      if (who && err instanceof JupiterError && !err.closed) return ask();
      throw err;
    });
    void noteOndoMarket(true).catch(() => {});
  } catch (err) {
    if (err instanceof JupiterError && err.closed) void noteOndoMarket(false).catch(() => {});
    asHttp(err);
  }
  const usdIn = Number(amount) / 1e6;
  const v = await valueOf(e, order.outAmount, usdIn);
  const quote: OndoQuote = {
    amountIn: amount,
    bridgedUsdc: b.amountOut,
    amountOut: order.outAmount,
    valueOutUsd: v?.valueOutUsd ?? null,
    costPct: v?.costPct ?? null,
    feesUsd: b.feesUsd,
    seconds: b.seconds,
    router: order.router,
  };
  return { equivalent: e, quote, bridge };
}

const cannotPrice = () => new HttpError(409, 'cannot_price', 'Can’t check this price against the market right now. Try again in a minute.');

const tooCostly = (e: Equivalent, pct: number) =>
  new HttpError(409, 'too_costly', `Buying ${e.symbol} now would cost ${pct}% in fees and price impact. Try a smaller amount or later.`);

/**
 * Step 1: the Base calls that bridge the person's USDC to their own Solana address, and the order row
 * (stage 'bridging'). Refused outside Ondo's hours and above the 3% cost limit, before any money moves.
 */
export async function startOndo(user: { id: string; address: string; solanaAddress: string }, mint: string, amount: string, origin: 'phone' | 'web') {
  const { equivalent: e, quote, bridge } = await quoteOndo(mint, amount, { wallet: user.address, solana: user.solanaAddress });
  if (quote.costPct == null) throw cannotPrice();
  if (quote.costPct > maxCostPct()) throw tooCostly(e, quote.costPct);
  const { calls, requestId } = await relayCalls(bridge);
  const id = requestId.toLowerCase();
  const j: OndoLegs = { recipient: user.solanaAddress, bridgedUsdc: quote.bridgedUsdc };
  await db
    .insert(xstockOrders)
    .values({ requestId: id, userId: user.id, symbol: e.ticker, mint, amountIn: amount, amountOut: quote.amountOut, status: 'pending', route: 'ondo', issuer: 'ondo', stage: 'bridging', origin, jupiter: j })
    .onConflictDoNothing();
  return { requestId: id, calls, quote, equivalent: e, recipient: user.solanaAddress };
}

async function save(r: Row, set: Partial<Row>) {
  await db
    .update(xstockOrders)
    .set({ ...set, updatedAt: new Date() })
    .where(eq(xstockOrders.requestId, r.requestId));
  Object.assign(r, set);
}

/** Moves an order along from what Relay and Solana say. Safe to call from any instance at any time. */
export async function refreshOndo(r: Row): Promise<Row> {
  const j = legs(r);
  try {
    if (r.stage === 'bridging') {
      const s = await relayStatus(r.requestId).catch(() => null);
      if (s?.status === 'success') {
        // Claim the move, so only one instance sends the "approve on your phone" push.
        const moved = await db
          .update(xstockOrders)
          .set({ stage: 'awaiting_signature', baseTx: s.baseTx, jupiter: { ...j, bridge: s }, updatedAt: new Date() })
          .where(and(eq(xstockOrders.requestId, r.requestId), eq(xstockOrders.stage, 'bridging')))
          .returning({ id: xstockOrders.requestId });
        Object.assign(r, { stage: 'awaiting_signature', baseTx: s.baseTx, jupiter: { ...j, bridge: s } });
        if (moved.length) {
          await notifyUsers(`ondo:${r.requestId}:sign`, [r.userId], {
            title: `Finish buying ${r.symbol}`,
            body: 'Your USDC reached Solana. Open Stokd to approve the purchase.',
            data: { kind: 'ondo_sign', requestId: r.requestId, mint: r.mint },
          }).catch((err) => log.warn({ err }, 'ondo push failed'));
        }
      } else if (s?.status === 'refund' || s?.status === 'failure') {
        await save(r, { stage: 'failed', status: s.status, baseTx: s.baseTx, jupiter: { ...j, bridge: s, error: { code: 'bridge_' + s.status, message: 'The bridge did not complete', at: nowIso() } } });
      } else if (!s?.baseTx && Date.now() - r.createdAt.getTime() > 60 * 60_000) {
        // Never paid (the wallet was closed, or the payment was declined): the bridge quote has long expired.
        await save(r, { stage: 'failed', status: 'failure', jupiter: { ...j, error: { code: 'unpaid', message: 'Not paid', at: nowIso() } } });
      } else if (s?.baseTx && s.baseTx !== r.baseTx) {
        await save(r, { baseTx: s.baseTx });
      }
    } else if (r.stage === 'swapping' && Date.now() - r.updatedAt.getTime() > 3 * 60_000) {
      // An /execute that never answered (a restart mid-call): let the phone ask again; a repeat fails on balance.
      await save(r, { stage: 'awaiting_signature', jupiter: { ...j, error: { code: 'retry', message: 'Try again', at: nowIso() } } });
    } else if (r.stage === 'returning' && j.return?.requestId) {
      const s = await relayStatus(j.return.requestId).catch(() => null);
      if (s?.status === 'success') {
        // This bridge runs the other way: Relay's "in" transaction is on Solana and its fill is on Base.
        await save(r, { stage: 'returned', status: 'refund', jupiter: { ...j, return: { ...j.return, baseTx: s.solanaTx } } });
      } else if (j.return.solanaTx && Date.now() - Date.parse(j.return.at) > 5 * 60_000) {
        const landed = await signatureStatus(j.return.solanaTx).catch(() => null);
        if (landed !== 'ok' && Date.now() - Date.parse(j.return.at) > 10 * 60_000) {
          await save(r, { stage: 'failed', jupiter: { ...j, error: { code: 'return_not_landed', message: 'Bringing the USDC back did not go through', at: nowIso() } } });
        }
      }
    }
  } catch (err) {
    log.warn({ err, requestId: r.requestId }, 'ondo refresh failed');
  }
  return r;
}

const ACTIVE: Stage[] = ['bridging', 'swapping', 'returning'];

/** Background: moves every active Ondo order along (bridging ones notify the phone). Every 20 seconds. */
export async function advanceOndoOrders() {
  const rows = await db.query.xstockOrders.findMany({
    where: and(eq(xstockOrders.route, 'ondo'), inArray(xstockOrders.stage, ACTIVE), lt(xstockOrders.createdAt, new Date(Date.now() - 5_000))),
    orderBy: desc(xstockOrders.createdAt),
    limit: 50,
  });
  for (const r of rows) await refreshOndo(r);
  return rows.length;
}

async function mine(userId: string, requestId: string) {
  const r = await db.query.xstockOrders.findFirst({ where: and(eq(xstockOrders.requestId, requestId.toLowerCase()), eq(xstockOrders.userId, userId), eq(xstockOrders.route, 'ondo')) });
  if (!r) throw new HttpError(404, 'not_found', 'No such order');
  return refreshOndo(r);
}

/** What the phone signs with: the USDC that arrived for this order (never more, so other USDC there is left alone). */
async function spendable(r: Row, solana: string) {
  const have = await tokenBalance(solana);
  const want = BigInt(legs(r).bridgedUsdc || '0');
  const amount = have < want ? have : want;
  if (amount < 1_000_000n) throw new HttpError(409, 'no_usdc', 'The USDC for this order isn’t at your Solana address yet.');
  return amount;
}

/** Throws unless `signed` is exactly the transaction Stokd handed out (by message hash) and signed by `solana`. */
function checkSigned(signedBase64: string, messageHash: string, solana: string) {
  let tx;
  try {
    tx = parseTransaction(Buffer.from(signedBase64, 'base64'));
  } catch {
    throw new HttpError(400, 'bad_transaction', 'That isn’t a Solana transaction');
  }
  if (sha(tx.message) !== messageHash) throw new HttpError(409, 'stale_transaction', 'That transaction is out of date. Get a fresh one and sign again.');
  const i = signerIndex(tx, solana);
  if (i < 0 || !ed25519.verify(tx.signatures[i]!, tx.message, base58.decode(solana))) throw new HttpError(401, 'bad_signature', 'That transaction isn’t signed by your Solana key');
  return tx;
}

const SIGNABLE: Stage[] = ['awaiting_signature', 'failed'];

/** Step 2: a fresh Jupiter order for this order's USDC, as an unsigned transaction for the person's Solana key. */
export async function ondoSwapTx(user: { id: string; solanaAddress: string }, requestId: string) {
  const r = await mine(user.id, requestId);
  if (!SIGNABLE.includes(r.stage as Stage)) throw new HttpError(409, 'not_ready', r.stage === 'bridging' ? 'Your USDC is still on its way to Solana.' : 'This order has nothing left to sign.');
  if (legs(r).recipient !== user.solanaAddress) throw new HttpError(409, 'solana_changed', 'This order’s USDC is at a different Solana address than the one linked now.');
  const e = await ondoEquivalent(r.mint);
  await assertOpen(r.mint, true);
  const amount = await spendable(r, user.solanaAddress);
  let order: JupOrder;
  try {
    order = await jupiterOrder({ inputMint: SOLANA_USDC, outputMint: r.mint, amount: amount.toString(), taker: user.solanaAddress });
  } catch (err) {
    if (err instanceof JupiterError && err.closed) void noteOndoMarket(false).catch(() => {});
    asHttp(err);
  }
  if (!order.transaction) {
    const why = order.router === 'jupiterz' && order.errorCode === 2 ? 'The market maker needs a token account that isn’t there yet.' : (order.errorMessage ?? 'No market maker could fill this right now.');
    throw new HttpError(502, 'no_route', why);
  }
  const v = await valueOf(e, order.outAmount, Number(r.amountIn) / 1e6);
  if (!v) throw cannotPrice();
  if (v.costPct > maxCostPct()) throw tooCostly(e, v.costPct);
  const tx = parseTransaction(Buffer.from(order.transaction, 'base64'));
  if (signerIndex(tx, user.solanaAddress) < 0) throw new HttpError(502, 'bad_route', 'Jupiter returned a transaction for someone else');
  const j = legs(r);
  const pending = { requestId: order.requestId, messageHash: sha(tx.message), inAmount: order.inAmount, outAmount: order.outAmount, router: order.router, at: nowIso() };
  await save(r, { jupiter: { ...j, pending } });
  return {
    requestId: r.requestId,
    transaction: order.transaction,
    jupiterRequestId: order.requestId,
    inAmount: order.inAmount,
    outAmount: order.outAmount,
    router: order.router,
    gasless: order.gasless ?? null,
    expireAt: order.expireAt ?? null,
    valueOutUsd: v?.valueOutUsd ?? null,
    costPct: v?.costPct ?? null,
    equivalent: e,
  };
}

/** Step 3: the signed order goes to Jupiter. Returns the order as it stands after. */
export async function ondoSubmitSwap(user: { id: string; solanaAddress: string }, requestId: string, body: { signedTransaction: string; jupiterRequestId: string }) {
  const r = await mine(user.id, requestId);
  const j = legs(r);
  if (!SIGNABLE.includes(r.stage as Stage) || !j.pending || j.pending.requestId !== body.jupiterRequestId) {
    throw new HttpError(409, 'stale_transaction', 'That transaction is out of date. Get a fresh one and sign again.');
  }
  checkSigned(body.signedTransaction, j.pending.messageHash, user.solanaAddress);
  // One /execute per order at a time.
  const claimed = await db
    .update(xstockOrders)
    .set({ stage: 'swapping', updatedAt: new Date() })
    .where(and(eq(xstockOrders.requestId, r.requestId), inArray(xstockOrders.stage, SIGNABLE)))
    .returning({ id: xstockOrders.requestId });
  if (!claimed.length) throw new HttpError(409, 'in_progress', 'This order is already being filled.');
  const back = r.stage as Stage;
  r.stage = 'swapping';
  let res;
  try {
    res = await jupiterExecute(body.signedTransaction, body.jupiterRequestId);
  } catch (err) {
    await save(r, { stage: back, jupiter: { ...j, error: { code: 'execute_error', message: err instanceof Error ? err.message : 'Jupiter refused', at: nowIso() } } });
    if (err instanceof JupiterError && err.closed) void noteOndoMarket(false).catch(() => {});
    asHttp(err);
  }
  const outcome = executeOutcome(res);
  if (outcome === 'done') {
    const executed = { signature: res.signature ?? null, inAmount: res.totalInputAmount ?? null, outAmount: res.totalOutputAmount ?? null, at: nowIso() };
    await save(r, {
      stage: 'done',
      status: 'success',
      solanaTx: res.signature ?? null,
      amountOut: res.totalOutputAmount && /^\d+$/.test(res.totalOutputAmount) ? res.totalOutputAmount : r.amountOut,
      // requestId/inAmount/outAmount/signature at the top too: the shape schema.ts documents for the Jupiter leg.
      jupiter: { ...j, pending: undefined, executed, error: undefined, requestId: body.jupiterRequestId, inAmount: executed.inAmount, outAmount: executed.outAmount, signature: executed.signature },
    });
  } else {
    // Expired: ask again. Failed: the USDC is still theirs on Solana; they can try again or bring it back.
    await save(r, {
      stage: outcome === 'expired' ? 'awaiting_signature' : 'failed',
      jupiter: { ...j, pending: undefined, error: { code: outcome === 'expired' ? 'expired' : `jupiter_${res.code}`, message: res.error ?? (outcome === 'expired' ? 'The price expired' : 'The swap failed'), at: nowIso() } },
    });
  }
  return { order: present(r), outcome };
}

// ---------------------------------------------------------------- bringing the USDC back to Base

type SolanaStep = { id: string; requestId?: string; items: { data: { instructions?: Instruction[] } }[] };

/** Relay's Solana deposit program and vault, from Relay's own chain list. */
function relaySolana() {
  return shared('equiv:relay-solana:v1', 3600, async () => {
    const d = await json<{ chains: { id: number; protocol?: { v2?: { depository?: string; depositoryVault?: string } } }[] }>('https://api.relay.link/chains', { headers: relayHeaders() });
    const p = d.chains.find((c) => c.id === SOLANA_CHAIN_ID)?.protocol?.v2;
    if (!p?.depository || !p.depositoryVault) throw new HttpError(502, 'upstream', 'Relay has no Solana depository');
    return { program: p.depository, vault: p.depositoryVault };
  });
}

const COMPUTE_BUDGET = 'ComputeBudget111111111111111111111111111111';
/** Network fee for one signature, with room for a priority fee. */
const MIN_LAMPORTS = 20_000;

/**
 * A transaction for the person's Solana key that sends this order's USDC back to their Base wallet through
 * Relay. Only Relay's deposit program (and compute budget) may be called, and only their key may sign.
 */
export async function ondoReturnTx(user: { id: string; address: string; solanaAddress: string }, requestId: string) {
  const r = await mine(user.id, requestId);
  if (!SIGNABLE.includes(r.stage as Stage)) throw new HttpError(409, 'not_ready', 'There’s no USDC waiting for this order.');
  if (legs(r).recipient !== user.solanaAddress) throw new HttpError(409, 'solana_changed', 'This order’s USDC is at a different Solana address than the one linked now.');
  const amount = await spendable(r, user.solanaAddress);
  if ((await solBalance(user.solanaAddress)) < MIN_LAMPORTS) {
    throw new HttpError(409, 'needs_sol', 'Sending USDC back needs a tiny amount of SOL (0.00002) at your Solana address for the network fee.', { solana: user.solanaAddress });
  }
  const q = await json<{ steps: SolanaStep[]; details: { currencyOut: { amount: string } } }>('https://api.relay.link/quote', {
    method: 'POST',
    headers: relayHeaders(),
    body: JSON.stringify({
      user: user.solanaAddress,
      recipient: user.address,
      originChainId: SOLANA_CHAIN_ID,
      destinationChainId: MARKET_CHAIN_ID,
      originCurrency: SOLANA_USDC,
      destinationCurrency: BASE_USDC,
      amount: amount.toString(),
      tradeType: 'EXACT_INPUT',
    }),
  });
  const { program, vault } = await relaySolana();
  const instructions = q.steps.flatMap((s) => s.items.flatMap((i) => i.data.instructions ?? []));
  const returnId = q.steps.find((s) => s.requestId)?.requestId;
  const ok =
    instructions.length > 0 &&
    instructions.every((ix) => ix.programId === program || ix.programId === COMPUTE_BUDGET) &&
    instructions.some((ix) => ix.programId === program && ix.keys.some((k) => k.pubkey === vault)) &&
    instructions.every((ix) => ix.keys.every((k) => !k.isSigner || k.pubkey === user.solanaAddress)) &&
    !!returnId &&
    /^0x[0-9a-f]{64}$/i.test(returnId);
  if (!ok) throw new HttpError(502, 'bad_route', 'Relay returned an unexpected transaction');
  const unsigned = compileLegacy(user.solanaAddress, await latestBlockhash(), instructions);
  if (unsigned.length > 1232) throw new HttpError(502, 'bad_route', 'Relay’s transaction is too large');
  const tx = parseTransaction(unsigned);
  const j = legs(r);
  await save(r, { jupiter: { ...j, return: { requestId: returnId!.toLowerCase(), messageHash: sha(tx.message), amount: amount.toString(), at: nowIso() } } });
  return { requestId: r.requestId, transaction: Buffer.from(unsigned).toString('base64'), returnRequestId: returnId!.toLowerCase(), amount: amount.toString(), toBase: q.details.currencyOut.amount };
}

/** Sends the signed return transaction to Solana and follows Relay until the USDC is on Base. */
export async function ondoSubmitReturn(user: { id: string; solanaAddress: string }, requestId: string, signedTransaction: string) {
  const r = await mine(user.id, requestId);
  const j = legs(r);
  if (!SIGNABLE.includes(r.stage as Stage) || !j.return) throw new HttpError(409, 'stale_transaction', 'That transaction is out of date. Get a fresh one and sign again.');
  checkSigned(signedTransaction, j.return.messageHash, user.solanaAddress);
  const signature = await sendTransaction(signedTransaction);
  await save(r, { stage: 'returning', jupiter: { ...j, return: { ...j.return, solanaTx: signature, at: nowIso() } } });
  return present(r);
}

// ---------------------------------------------------------------- what the apps see

/** Any equivalent order (Relay or Ondo) as the apps show it. `needsPhone`: an Ondo order waiting for the linked phone's Solana signature. */
export function present(r: Row) {
  const j = legs(r);
  return {
    requestId: r.requestId,
    symbol: r.symbol,
    mint: r.mint,
    issuer: r.issuer,
    route: r.route,
    stage: r.stage,
    origin: r.origin,
    status: r.status,
    amountIn: r.amountIn,
    amountOut: r.amountOut,
    baseTx: r.baseTx,
    solanaTx: r.solanaTx,
    bridgeTx: j.bridge?.solanaTx ?? null,
    returnTx: j.return?.solanaTx ?? null,
    recipient: j.recipient ?? null,
    error: j.error ?? null,
    // Waiting on the phone: USDC sits at their Solana address (never for an order that wasn't paid or was refunded on Base).
    needsPhone: r.route === 'ondo' && (r.stage === 'awaiting_signature' || (r.stage === 'failed' && !!j.bridge && j.bridge.status === 'success' && j.error?.code !== 'unpaid')),
    attestationUid: r.attestationUid,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

export async function ondoOrder(userId: string, requestId: string) {
  return present(await mine(userId, requestId));
}
