/**
 * Receipts on Base: for every purchase delivered on Solana, one EAS attestation from Stokd's attester key to the
 * buyer's Base wallet (schema.ts). Started by the API process; off unless EAS_ATTESTER_KEY and EAS_SCHEMA_UID
 * are set.
 *
 * Before attesting, the worker checks both legs itself: the Base payment transaction succeeded and moved the
 * order's USDC out of the buyer's own wallet, and the Solana delivery transaction is finalized and moved the
 * token to the buyer. The amount, decimals, recipient and time
 * in the receipt come from that Solana transaction, not from the quote.
 *
 * Never twice for one order:
 * - One pass at a time across instances (a Postgres advisory lock), and each order is claimed with a lease
 *   (logic.ts CLAIM_SQL).
 * - The signed transaction is saved before it's broadcast. A later pass looks for its receipt, or sends the
 *   same bytes again, or re-signs the same nonce with higher fees: all versions share one nonce, so only one
 *   can ever be mined.
 * - A new nonce is used only once the old one was taken by something else and none of our hashes is mined,
 *   and only after base.easscan.org shows no receipt for the order.
 */
import { eq } from 'drizzle-orm';
import {
  createPublicClient,
  encodeFunctionData,
  fallback,
  formatEther,
  getAddress,
  http,
  keccak256,
  parseTransaction,
  TransactionReceiptNotFoundError,
  type Address,
  type Hex,
  type TransactionReceipt,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { base } from 'viem/chains';
import { publicActionsL2 } from 'viem/op-stack';

import { db, schema, sqlClient } from '../db/client.js';
import { env, log as rootLog } from '../env.js';
import { BASE_USDC } from '../market/dex.js';
import { alchemyRpcUrl, solanaRpc } from '../providers/alchemy.js';
import { attestedUid, backoffSeconds, bumpedFees, CLAIM_SQL, deliveryTx, DUE_SQL, hashList, nextStep, readDelivery, usdcPaidBy, type DueRow, type SolanaTx } from './logic.js';
import { attestArgs, decodeReceipt, EAS_ADDRESS, easAbi, encodeReceipt, RECEIPT_SCHEMA_UID, SCHEMA_REGISTRY_ADDRESS, schemaRegistryAbi } from './schema.js';

const log = rootLog.child({ mod: 'receipts' });

const EVERY_MS = 30_000;
const BATCH = 5;
/** How long a claimed order is held by one pass. */
const LEASE_S = 5 * 60;
/** Waiting for a just-sent transaction before leaving it to the next pass. */
const RECEIPT_WAIT_MS = 45_000;
const LOCK_KEY = 'stokd:receipts';

class Later extends Error {
  constructor(
    message: string,
    readonly seconds?: number,
  ) {
    super(message);
  }
}

/** Starts the receipt worker. Returns its stop function. */
export function startReceipts(): () => void {
  if (!env.EAS_ATTESTER_KEY || !env.EAS_SCHEMA_UID) {
    log.info('receipts on Base are off (EAS_ATTESTER_KEY or EAS_SCHEMA_UID not set)');
    return () => {};
  }
  if (env.EAS_SCHEMA_UID.toLowerCase() !== RECEIPT_SCHEMA_UID.toLowerCase()) {
    log.error({ expected: RECEIPT_SCHEMA_UID }, 'receipts off: EAS_SCHEMA_UID is not the UID of the schema in receipts/schema.ts');
    return () => {};
  }
  const account = privateKeyToAccount(env.EAS_ATTESTER_KEY as Hex);
  const ctx: Ctx = { account, client: baseClient(), schema: RECEIPT_SCHEMA_UID, registered: false, stopped: false };
  log.info({ attester: account.address, schema: ctx.schema }, 'receipts on Base are on');

  let running: Promise<void> | null = null;
  const tick = () => {
    if (running || ctx.stopped) return;
    running = pass(ctx)
      .catch((err) => log.error({ err }, 'receipts pass failed'))
      .finally(() => {
        running = null;
      });
  };
  const first = setTimeout(tick, 15_000);
  const timer = setInterval(tick, EVERY_MS);
  first.unref();
  timer.unref();
  return () => {
    ctx.stopped = true;
    clearTimeout(first);
    clearInterval(timer);
  };
}

/**
 * Base mainnet through Alchemy (when set) then the app's Base RPC (MARKET_RPC_URL), with the OP-stack L1 fee
 * estimate. Not batched. Sending the same signed bytes through either RPC is the same transaction, so falling over
 * never sends anything twice.
 */
const baseClient = () => {
  const opts = { timeout: 15_000, retryCount: 2, retryDelay: 500 } as const;
  const alchemy = alchemyRpcUrl(8453);
  const transport = alchemy
    ? fallback([http(alchemy, opts), http(env.MARKET_RPC_URL, opts)], { rank: { interval: 60_000, sampleCount: 5, timeout: 3_000 } })
    : http(env.MARKET_RPC_URL, opts);
  return createPublicClient({ chain: base, transport }).extend(publicActionsL2());
};
type Ctx = { account: ReturnType<typeof privateKeyToAccount>; client: ReturnType<typeof baseClient>; schema: Hex; registered: boolean; stopped: boolean };

async function pass(ctx: Ctx) {
  if (!ctx.registered) {
    const rec = await ctx.client.readContract({ address: SCHEMA_REGISTRY_ADDRESS, abi: schemaRegistryAbi, functionName: 'getSchema', args: [ctx.schema] });
    if (rec.uid !== ctx.schema) {
      log.error({ schema: ctx.schema }, 'receipts waiting: the schema is not registered on Base yet (scripts/register-receipt-schema.ts)');
      return;
    }
    ctx.registered = true;
  }
  // One pass at a time across API instances. A session lock on a reserved connection (no open transaction, so
  // no idle-in-transaction timeout); if the connection drops, Postgres frees the lock and the claims still hold.
  const conn = await sqlClient.reserve();
  try {
    const [lock] = await conn.unsafe<{ ok: boolean }[]>('select pg_try_advisory_lock(hashtext($1)) as ok', [LOCK_KEY]);
    if (!lock?.ok) return;
    try {
      const due = await sqlClient.unsafe<DueRow[]>(DUE_SQL, [BATCH]);
      for (const order of due) {
        if (ctx.stopped) break;
        await one(ctx, order);
      }
    } finally {
      await conn.unsafe('select pg_advisory_unlock(hashtext($1))', [LOCK_KEY]).catch(() => {});
    }
  } finally {
    conn.release();
  }
}

type Claim = { request_id: string; signed_tx: string | null; tx_hash: string | null; signed_at: Date | null; tries: number; uid: string | null };

async function one(ctx: Ctx, order: DueRow) {
  const [claim] = await sqlClient.unsafe<Claim[]>(CLAIM_SQL, [order.request_id, LEASE_S]);
  if (!claim) return; // Another pass has it.
  const id = order.request_id;
  try {
    if (claim.uid) return await finish(id, claim.uid as Hex);
    if (claim.signed_tx) {
      const done = await resolve(ctx, order, claim);
      if (done) return;
    }
    await attest(ctx, order);
  } catch (err) {
    const later = err instanceof Later;
    const seconds = later && err.seconds ? err.seconds : backoffSeconds(claim.tries);
    const message = err instanceof Error ? err.message : String(err);
    if (later) log.warn({ requestId: id, tries: claim.tries, retryIn: seconds, reason: message }, 'receipt not written yet');
    else log.error({ requestId: id, tries: claim.tries, retryIn: seconds, err }, 'receipt not written yet');
    await db
      .update(schema.orderReceipts)
      .set({ nextAt: new Date(Date.now() + seconds * 1000), lastError: message.slice(0, 500), updatedAt: new Date() })
      .where(eq(schema.orderReceipts.requestId, id));
  }
}

/** The UID is on Base: store it where the apps read it. */
async function finish(requestId: string, uid: Hex) {
  await db.transaction(async (tx) => {
    await tx.update(schema.orderReceipts).set({ uid, lastError: null, updatedAt: new Date() }).where(eq(schema.orderReceipts.requestId, requestId));
    await tx.update(schema.xstockOrders).set({ attestationUid: uid }).where(eq(schema.xstockOrders.requestId, requestId));
  });
  log.info({ requestId, uid }, 'receipt written on Base');
}

/**
 * Settles an earlier attempt. Returns true when this pass is done with the order (recorded, or waiting on the
 * transaction already out), false when a fresh attempt is safe.
 */
async function resolve(ctx: Ctx, order: DueRow, claim: Claim): Promise<boolean> {
  const raw = claim.signed_tx as Hex;
  const hashes = hashList(claim.tx_hash) as Hex[];
  const parsed = parseTransaction(raw);
  const txNonce = parsed.nonce ?? 0;
  let mined: TransactionReceipt | null = null;
  for (const hash of hashes) {
    // Only "not found" means not mined. Any other RPC error ends the pass: guessing "not mined" could sign twice.
    mined = await ctx.client.getTransactionReceipt({ hash }).catch((err) => {
      if (err instanceof TransactionReceiptNotFoundError) return null;
      throw new Later('could not read the attest transaction from Base', 60);
    });
    if (mined) break;
  }
  const latestNonce = await ctx.client.getTransactionCount({ address: ctx.account.address, blockTag: 'latest' });
  const step = nextStep({
    mined: mined ? mined.status : null,
    txNonce,
    latestNonce,
    ageMs: Date.now() - (claim.signed_at?.getTime() ?? 0),
  });
  switch (step) {
    case 'record': {
      const uid = attestedUid(mined!.logs, ctx.account.address, ctx.schema);
      if (!uid) throw new Error(`transaction ${mined!.transactionHash} succeeded without an Attested event`);
      await finish(order.request_id, uid);
      return true;
    }
    case 'reverted':
      await clearAttempt(order.request_id);
      throw new Error(`attest transaction ${mined!.transactionHash} reverted`);
    case 'rebroadcast':
      await ctx.client.sendRawTransaction({ serializedTransaction: raw }).catch(() => {});
      throw new Later('waiting for the attest transaction to be mined', 30);
    case 'bump': {
      const now = await ctx.client.estimateFeesPerGas();
      const fees = bumpedFees({ maxFeePerGas: parsed.maxFeePerGas ?? 0n, maxPriorityFeePerGas: parsed.maxPriorityFeePerGas ?? 0n }, now);
      // Same nonce, call and gas; only the fees change. Both versions can't be mined: they share the nonce.
      const signed = await ctx.account.signTransaction({
        to: parsed.to!,
        data: parsed.data!,
        gas: parsed.gas!,
        nonce: txNonce,
        value: 0n,
        chainId: base.id,
        type: 'eip1559',
        ...fees,
      });
      await saveAttempt(order.request_id, signed, [...hashes, keccak256(signed)]);
      await ctx.client.sendRawTransaction({ serializedTransaction: signed }).catch((err) => log.warn({ err, requestId: order.request_id }, 'replacement not accepted yet'));
      throw new Later('attest transaction re-sent with higher fees', 30);
    }
    case 'wait':
      throw new Later('nonce used; waiting for the receipt to show', 30);
    case 'verify-then-resign': {
      // None of our hashes can be mined now. Belt and braces: ask the public index whether this order already
      // has a receipt from us (a receipt we failed to see). If the index can't answer, try again later.
      const existing = await findOnEasscan(ctx, order);
      if (existing) {
        await finish(order.request_id, existing);
        return true;
      }
      await clearAttempt(order.request_id);
      return false;
    }
  }
}

async function attest(ctx: Ctx, order: DueRow) {
  const receipt = await buildReceipt(ctx, order);
  const data = encodeReceipt(receipt);
  const recipient = getAddress(order.address);
  const call = { address: EAS_ADDRESS, abi: easAbi, functionName: 'attest', args: attestArgs(ctx.schema, recipient, data) } as const;

  const [gasEstimate, fees, nonce, balance] = await Promise.all([
    ctx.client.estimateContractGas({ ...call, account: ctx.account }),
    ctx.client.estimateFeesPerGas(),
    ctx.client.getTransactionCount({ address: ctx.account.address, blockTag: 'pending' }),
    ctx.client.getBalance({ address: ctx.account.address }),
  ]);
  const gas = (gasEstimate * 125n) / 100n;
  // Room for the base fee to triple before it's mined; what's paid is the actual base fee plus the tip.
  const maxFeePerGas = fees.maxFeePerGas * 3n;
  const maxPriorityFeePerGas = fees.maxPriorityFeePerGas;
  const request = { to: EAS_ADDRESS, data: encodeFunctionData(call), gas, nonce, maxFeePerGas, maxPriorityFeePerGas, value: 0n, chainId: base.id, type: 'eip1559' } as const;
  const l1Fee = await ctx.client.estimateL1Fee({ account: ctx.account, to: EAS_ADDRESS, data: request.data }).catch(() => 0n);
  const need = gas * maxFeePerGas + l1Fee;
  if (balance < need) {
    log.error(
      { attester: ctx.account.address, balanceEth: formatEther(balance), needEth: formatEther(need) },
      'receipts paused: the attester is out of ETH on Base. Send a little ETH on Base to the attester address.',
    );
    throw new Later('attester is low on ETH on Base', 10 * 60);
  }
  if (balance < need * 20n) log.warn({ attester: ctx.account.address, balanceEth: formatEther(balance) }, 'the receipt attester is running low on ETH on Base');

  const signed = await ctx.account.signTransaction(request);
  const hash = keccak256(signed);
  // Saved before it's broadcast: whatever happens next, a later pass finds this exact transaction.
  await saveAttempt(order.request_id, signed, [hash]);
  await ctx.client.sendRawTransaction({ serializedTransaction: signed }).catch((err) => log.warn({ err, requestId: order.request_id }, 'attest broadcast refused; will retry'));
  const mined = await ctx.client.waitForTransactionReceipt({ hash, timeout: RECEIPT_WAIT_MS, pollingInterval: 1_000 }).catch(() => null);
  if (!mined) throw new Later('attest transaction sent; waiting for it to be mined', 30);
  if (mined.status !== 'success') {
    await clearAttempt(order.request_id);
    throw new Error(`attest transaction ${hash} reverted`);
  }
  const uid = attestedUid(mined.logs, ctx.account.address, ctx.schema);
  if (!uid) throw new Error(`transaction ${hash} succeeded without an Attested event`);
  await finish(order.request_id, uid);
}

async function saveAttempt(requestId: string, signed: Hex, hashes: Hex[]) {
  await db
    .update(schema.orderReceipts)
    .set({ signedTx: signed, txHash: hashes.join(','), signedAt: new Date(), updatedAt: new Date() })
    .where(eq(schema.orderReceipts.requestId, requestId));
}

async function clearAttempt(requestId: string) {
  await db.update(schema.orderReceipts).set({ signedTx: null, txHash: null, signedAt: null, updatedAt: new Date() }).where(eq(schema.orderReceipts.requestId, requestId));
}

/** Checks both legs and reads the delivery from Solana. Throws Later while something isn't final yet. */
async function buildReceipt(ctx: Ctx, order: DueRow) {
  const sig = deliveryTx(order);
  if (!sig) throw new Later('no delivery transaction recorded yet', 120);
  if (!/^0x[0-9a-fA-F]{64}$/.test(order.base_tx)) throw new Error('the Base payment hash is not a transaction hash');

  const paid = await ctx.client.getTransactionReceipt({ hash: order.base_tx as Hex }).catch(() => null);
  if (!paid) throw new Later('Base payment not found yet', 60);
  if (paid.status !== 'success') throw new Error('the Base payment transaction reverted');
  // The payment must be this buyer's own: their wallet sent at least the order's USDC in that transaction.
  // Otherwise anyone could pin someone else's payment to an order and get a receipt for it.
  const sent = usdcPaidBy(paid.logs, order.address, BASE_USDC);
  if (sent < BigInt(order.amount_in)) throw new Later(`payment check: the buyer's wallet sent ${sent} of ${order.amount_in} USDC units in that transaction`, 3600);

  const res = await fetch(await solanaRpc(), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    signal: AbortSignal.timeout(15_000),
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'getTransaction',
      params: [sig, { encoding: 'jsonParsed', commitment: 'finalized', maxSupportedTransactionVersion: 0 }],
    }),
  });
  if (!res.ok) throw new Later(`Solana RPC answered ${res.status}`, 60);
  const body = (await res.json()) as { result?: SolanaTx | null; error?: { message: string } };
  if (body.error) throw new Later(`Solana RPC: ${body.error.message}`, 60);
  if (!body.result) throw new Later('delivery not finalized on Solana yet', 60);
  const delivery = readDelivery(body.result, order.mint, order.solana_address);
  // Not something a retry soon will change: look again in an hour, and say why in the logs.
  if ('problem' in delivery) throw new Later(`delivery check: ${delivery.problem}`, 3600);
  // Where the buyer's balance of this token lives on Solana, for the apps' "Your balance" link.
  if (delivery.tokenAccount) {
    await db.update(schema.orderReceipts).set({ tokenAccount: delivery.tokenAccount }).where(eq(schema.orderReceipts.requestId, order.request_id));
  }

  return {
    orderId: order.request_id as Hex,
    ticker: order.symbol,
    issuer: order.issuer,
    chain: 'solana',
    token: order.mint,
    amount: delivery.amount,
    decimals: delivery.decimals,
    usdcPaid: BigInt(order.amount_in),
    baseTx: order.base_tx as Hex,
    solanaTx: sig,
    deliveredTo: delivery.owner,
    deliveredAt: BigInt(delivery.deliveredAt),
  };
}

/**
 * Our receipt for this order on base.easscan.org's public index, if there is one. Throws when the index can't
 * answer, so the caller waits rather than risk a second receipt.
 */
async function findOnEasscan(ctx: Ctx, order: DueRow): Promise<Hex | null> {
  const res = await fetch('https://base.easscan.org/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    signal: AbortSignal.timeout(15_000),
    body: JSON.stringify({
      query: 'query($w: AttestationWhereInput){ attestations(where: $w, take: 100, orderBy: [{ time: desc }]) { id data } }',
      variables: { w: { schemaId: { equals: ctx.schema }, attester: { equals: ctx.account.address }, recipient: { equals: getAddress(order.address) } } },
    }),
  });
  if (!res.ok) throw new Later(`easscan answered ${res.status}`, 120);
  const body = (await res.json()) as { data?: { attestations: { id: Hex; data: Hex }[] }; errors?: unknown };
  if (!body.data) throw new Later('easscan gave no answer', 120);
  for (const a of body.data.attestations) {
    try {
      if (decodeReceipt(a.data).orderId.toLowerCase() === order.request_id.toLowerCase()) return a.id;
    } catch {
      // Not ours to read.
    }
  }
  return null;
}
