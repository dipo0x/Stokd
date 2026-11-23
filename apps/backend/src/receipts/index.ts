/**
 * Receipts on Base for purchases delivered off Base. schema.ts: what a receipt says. worker.ts: writes them.
 */
import { inArray } from 'drizzle-orm';

import { db, schema } from '../db/client.js';
import { easscanUrl, isUid } from './schema.js';

export { startReceipts } from './worker.js';

const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/**
 * Adds the Base receipt to an order for the apps: its UID and its page on base.easscan.org (null until it's
 * written), and the Solana token account holding what was delivered (null until the delivery was checked).
 */
export function withReceipt<T extends { attestationUid?: string | null }>(order: T, tokenAccount: string | null = null) {
  const uid = isUid(order.attestationUid) ? order.attestationUid : null;
  return {
    ...order,
    attestationUid: uid,
    attestationUrl: uid ? easscanUrl(uid) : null,
    tokenAccount: tokenAccount && SOLANA_ADDRESS.test(tokenAccount) ? tokenAccount : null,
  };
}

/** withReceipt for a list of orders, with one query for their token accounts. */
export async function withReceipts<T extends { requestId: string; attestationUid?: string | null }>(orders: T[]) {
  const ids = orders.map((o) => o.requestId);
  const rows = ids.length
    ? await db
        .select({ requestId: schema.orderReceipts.requestId, tokenAccount: schema.orderReceipts.tokenAccount })
        .from(schema.orderReceipts)
        .where(inArray(schema.orderReceipts.requestId, ids))
        // Before migration 0018 is applied the table isn't there: orders still load, just without it.
        .catch(() => [])
    : [];
  const accounts = new Map(rows.map((r) => [r.requestId, r.tokenAccount]));
  return orders.map((o) => withReceipt(o, accounts.get(o.requestId) ?? null));
}
