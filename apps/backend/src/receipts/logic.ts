/**
 * The decisions behind the receipt worker, kept pure so they can be tested without a chain or a database.
 */
import { decodeEventLog, erc20Abi, type Address, type Hex } from 'viem';

import { EAS_ADDRESS, easAbi } from './schema.js';

// ---------------------------------------------------------------- what an earlier attempt became

/** Wait this long before believing a signed transaction is gone: a public RPC can lag on receipts. */
export const DEAD_AFTER_MS = 3 * 60_000;
/** A signed transaction still unmined after this long (its nonce still open) is re-signed with higher fees. */
export const STUCK_AFTER_MS = 5 * 60_000;

export type Previous = {
  /** Receipt of any of the hashes signed for this attempt's nonce, if one is mined. */
  mined: 'success' | 'reverted' | null;
  /** The nonce every transaction of this attempt was signed with. */
  txNonce: number;
  /** The attester's mined transaction count (`latest`). Nonce n is used once this is above n. */
  latestNonce: number;
  /** Since the newest signature of this attempt. */
  ageMs: number;
};

export type Step =
  /** Mined and succeeded: read the UID from its receipt. */
  | 'record'
  /** Mined and reverted: nothing was attested, so a new attempt is safe (after a backoff). */
  | 'reverted'
  /** The nonce is still open: send the same signed bytes again. They can only ever be mined once. */
  | 'rebroadcast'
  /** The nonce is still open and it's been a while: sign the same nonce again with higher fees. Only one of them can be mined. */
  | 'bump'
  /** The nonce was used, but no receipt for our hashes yet: give the RPC time. */
  | 'wait'
  /** The nonce was used by something else long enough ago: none of ours can be mined now. Check Base for a receipt anyway, then sign afresh. */
  | 'verify-then-resign';

export function nextStep(p: Previous): Step {
  if (p.mined === 'success') return 'record';
  if (p.mined === 'reverted') return 'reverted';
  if (p.latestNonce <= p.txNonce) return p.ageMs >= STUCK_AFTER_MS ? 'bump' : 'rebroadcast';
  return p.ageMs >= DEAD_AFTER_MS ? 'verify-then-resign' : 'wait';
}

/** Seconds before the next try: 30s, 1m, 2m, 4m, ... capped at an hour. */
export const backoffSeconds = (tries: number) => Math.min(3600, 30 * 2 ** Math.max(0, tries - 1));

/** Fees for a replacement: at least 25% over the last (nodes require 10%), and at least what's needed now. */
export function bumpedFees(prev: { maxFeePerGas: bigint; maxPriorityFeePerGas: bigint }, now: { maxFeePerGas: bigint; maxPriorityFeePerGas: bigint }) {
  const up = (v: bigint) => (v * 125n) / 100n + 1n;
  const max = (a: bigint, b: bigint) => (a > b ? a : b);
  const maxPriorityFeePerGas = max(up(prev.maxPriorityFeePerGas), now.maxPriorityFeePerGas);
  return { maxPriorityFeePerGas, maxFeePerGas: max(max(up(prev.maxFeePerGas), now.maxFeePerGas), maxPriorityFeePerGas) };
}

/** Hashes are kept as one comma-separated column: every transaction signed for the attempt's nonce. */
export const hashList = (v: string | null | undefined) => (v ? v.split(',').filter(Boolean) : []);

// ---------------------------------------------------------------- reading the UID back

type Log = { address: string; topics: readonly Hex[] | Hex[]; data: Hex };

/** The UID of our attestation in a mined transaction's logs: emitted by EAS, from our attester, on our schema. */
export function attestedUid(logs: readonly Log[], attester: Address, schema: Hex): Hex | null {
  for (const l of logs) {
    if (l.address.toLowerCase() !== EAS_ADDRESS.toLowerCase()) continue;
    try {
      const ev = decodeEventLog({ abi: easAbi, eventName: 'Attested', topics: l.topics as [Hex, ...Hex[]], data: l.data });
      if (ev.args.attester.toLowerCase() === attester.toLowerCase() && ev.args.schemaUID.toLowerCase() === schema.toLowerCase()) return ev.args.uid;
    } catch {
      // Another event from EAS.
    }
  }
  return null;
}

/**
 * The USDC (`usdc`, the token contract) that `payer` sent in a mined transaction: the sum of its Transfer events
 * from that address. A smart account's payment is mined by a bundler, so the transaction's own `from` says
 * nothing about who paid; the Transfer events do.
 */
export function usdcPaidBy(logs: readonly Log[], payer: string, usdc: string): bigint {
  let paid = 0n;
  for (const l of logs) {
    if (l.address.toLowerCase() !== usdc.toLowerCase()) continue;
    try {
      const ev = decodeEventLog({ abi: erc20Abi, eventName: 'Transfer', topics: l.topics as [Hex, ...Hex[]], data: l.data });
      if (ev.args.from.toLowerCase() === payer.toLowerCase()) paid += ev.args.value;
    } catch {
      // An Approval or another event from the token.
    }
  }
  return paid;
}

// ---------------------------------------------------------------- reading the delivery on Solana

type TokenBalance = { accountIndex: number; mint: string; owner?: string; uiTokenAmount: { amount: string; decimals: number } };
export type SolanaTx = {
  blockTime: number | null;
  transaction?: { message?: { accountKeys?: ({ pubkey: string } | string)[] } };
  meta: { err: unknown; preTokenBalances?: TokenBalance[] | null; postTokenBalances?: TokenBalance[] | null } | null;
};

export type Delivery = { owner: string; amount: bigint; decimals: number; deliveredAt: number; /** The owner's token account it went to, when the transaction lists it. */ tokenAccount: string | null };

/**
 * What a finalized Solana transaction delivered of `mint`: the owner whose balance of it went up, by how much.
 * Only `expectedOwner` (the buyer's linked address) counts: a delivery to anyone else is no delivery to this buyer.
 * Returns a reason instead when the transaction doesn't show a delivery we can stand behind.
 */
export function readDelivery(tx: SolanaTx, mint: string, expectedOwner: string | null): Delivery | { problem: string } {
  if (!tx.meta) return { problem: 'no transaction metadata' };
  if (tx.meta.err) return { problem: 'the Solana transaction failed' };
  if (tx.blockTime == null) return { problem: 'no block time' };
  const delta = new Map<string, bigint>();
  const accountOf = new Map<string, number>();
  let decimals: number | null = null;
  const add = (list: TokenBalance[] | null | undefined, sign: 1n | -1n) => {
    for (const b of list ?? []) {
      if (b.mint !== mint || !b.owner) continue;
      decimals = b.uiTokenAmount.decimals;
      delta.set(b.owner, (delta.get(b.owner) ?? 0n) + sign * BigInt(b.uiTokenAmount.amount));
      if (sign === 1n) accountOf.set(b.owner, b.accountIndex);
    }
  };
  add(tx.meta.postTokenBalances, 1n);
  add(tx.meta.preTokenBalances, -1n);
  const received = [...delta].filter(([, d]) => d > 0n);
  // Only a delivery to the buyer's own linked address counts. No "the only one who received it" fallback: that
  // would let a receipt name this buyer for a token that went to someone else.
  if (!expectedOwner) return { problem: 'the buyer has no Solana address on file' };
  const pick = received.find(([o]) => o === expectedOwner);
  if (!pick || decimals == null) {
    return { problem: received.length ? 'the token went to an address that is not the buyer’s' : 'this token was not delivered in that transaction' };
  }
  const key = tx.transaction?.message?.accountKeys?.[accountOf.get(pick[0]) ?? -1];
  const tokenAccount = typeof key === 'string' ? key : (key?.pubkey ?? null);
  return { owner: pick[0], amount: pick[1], decimals, deliveredAt: tx.blockTime, tokenAccount };
}

// ---------------------------------------------------------------- claiming rows

/**
 * Takes an order for one pass: creates or updates its order_receipts row only if its next_at has come, pushing
 * next_at out by a lease ($2 seconds) so no other pass or instance takes it meanwhile. Returns the row when this
 * pass won it, nothing otherwise. One statement, so two claimers can never both win.
 */
export const CLAIM_SQL = `
insert into order_receipts (request_id, tries, next_at)
values ($1, 1, now() + make_interval(secs => $2))
on conflict (request_id) do update
  set tries = order_receipts.tries + 1, next_at = excluded.next_at, updated_at = now()
  where order_receipts.next_at <= now()
returning request_id, signed_tx, tx_hash, signed_at, tries, uid`;

/**
 * Orders that are delivered and have no receipt yet, oldest first. A Relay order is delivered when Relay says
 * success (it delivered the token); an Ondo order when its Jupiter leg is done.
 */
export const DUE_SQL = `
select o.request_id, o.symbol, o.mint, o.amount_in, o.base_tx, o.solana_tx, o.route, o.issuer, o.jupiter,
       u.address, u.solana_address
  from xstock_orders o
  join users u on u.id = o.user_id
  left join order_receipts r on r.request_id = o.request_id
 where o.attestation_uid is null
   and o.side = 'buy'
   and o.base_tx is not null
   and ((o.route = 'relay' and o.status = 'success' and o.solana_tx is not null) or (o.route = 'ondo' and o.stage = 'done'))
   and (r.next_at is null or r.next_at <= now())
 order by o.updated_at
 limit $1`;

export type DueRow = {
  request_id: string;
  symbol: string;
  mint: string;
  amount_in: string;
  base_tx: string;
  solana_tx: string | null;
  route: string;
  issuer: string;
  jupiter: { signature?: string } | null;
  address: string;
  solana_address: string | null;
};

/** The Solana transaction that delivered the stock: Relay's fill, or the Jupiter swap for Ondo. */
export const deliveryTx = (o: Pick<DueRow, 'route' | 'solana_tx' | 'jupiter'>) => (o.route === 'ondo' ? (o.jupiter?.signature ?? null) : o.solana_tx);
