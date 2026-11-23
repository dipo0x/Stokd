/**
 * The receipt worker's SQL (receipts/logic.ts) against the real migrations, in an in-process Postgres.
 * Which orders are due for a receipt, and that a claim can be won by exactly one pass.
 */
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { CLAIM_SQL, DUE_SQL } from '../../src/receipts/logic.js';
import { migratedDb } from './migrations.js';

let db: PGlite;
let n = 0;
const hex = (k: number) => `0x${k.toString(16).padStart(64, '0')}`;

beforeAll(async () => {
  db = await migratedDb();
});
afterAll(async () => {
  await db.close();
});

async function order(o: { status?: string; route?: string; stage?: string | null; solanaTx?: string | null; uid?: string | null } = {}) {
  const id = hex(++n);
  const { rows } = await db.query<{ id: string }>(`insert into users (address, solana_address) values ($1, $2) returning id`, [`0x${n.toString(16).padStart(40, '0')}`, `SOL${n}`]);
  await db.query(
    `insert into xstock_orders (request_id, user_id, symbol, mint, amount_in, status, base_tx, solana_tx, route, stage, attestation_uid)
     values ($1, $2, 'COIN', 'MINT', 25000000, $3, $4, $5, $6, $7, $8)`,
    [id, rows[0]!.id, o.status ?? 'success', hex(1000 + n), o.solanaTx === undefined ? 'SIG' : o.solanaTx, o.route ?? 'relay', o.stage ?? null, o.uid ?? null],
  );
  return id;
}

const due = async () => (await db.query<{ request_id: string }>(DUE_SQL, [100])).rows.map((r) => r.request_id);
const claim = async (id: string, leaseS = 300) => (await db.query<{ tries: number }>(CLAIM_SQL, [id, leaseS])).rows[0] ?? null;

describe('orders due for a receipt', () => {
  it('lists delivered orders without a receipt, and nothing else', async () => {
    const ok = await order();
    const pending = await order({ status: 'pending' });
    const refunded = await order({ status: 'refund' });
    const noDelivery = await order({ solanaTx: null });
    const done = await order({ uid: hex(9999) });
    const ondoBridging = await order({ route: 'ondo', stage: 'swapping' });
    const ondoDone = await order({ route: 'ondo', stage: 'done' });
    const list = await due();
    expect(list).toContain(ok);
    expect(list).toContain(ondoDone);
    for (const id of [pending, refunded, noDelivery, done, ondoBridging]) expect(list).not.toContain(id);
  });

  it('is won by one claim only, and comes back once the lease or backoff is over', async () => {
    const id = await order();
    const [a, b] = await Promise.all([claim(id), claim(id)]);
    expect([a, b].filter(Boolean)).toHaveLength(1);
    expect(await claim(id)).toBeNull();
    expect(await due()).not.toContain(id);

    await db.query(`update order_receipts set next_at = now() - interval '1 second' where request_id = $1`, [id]);
    expect(await due()).toContain(id);
    expect(await claim(id)).toMatchObject({ tries: 2 });
  });

  it('goes with its order when the order is deleted', async () => {
    const id = await order();
    await claim(id);
    await db.query(`delete from xstock_orders where request_id = $1`, [id]);
    const { rows } = await db.query(`select 1 from order_receipts where request_id = $1`, [id]);
    expect(rows).toHaveLength(0);
  });
});
