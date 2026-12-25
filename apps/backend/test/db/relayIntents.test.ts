/**
 * Recording an xStock order (routes/xstocks.ts) against the real migrations: only a Relay request this server
 * built for the same account can be recorded, and the amount kept is the one the server quoted, not what the
 * client sends afterwards. Relay itself, eligibility and market hours are stubbed.
 */
import type { PGlite } from '@electric-sql/pglite';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { migratedDb } from './migrations.js';

process.env.DEV_AUTH = 'true';

let pg: PGlite;
const holder: { db?: unknown } = {};

vi.mock('../../src/db/client.js', async () => {
  const schema = await vi.importActual<typeof import('../../src/db/schema.js')>('../../src/db/schema.js');
  return {
    schema,
    get db() {
      return holder.db;
    },
  };
});
vi.mock('../../src/cache.js', async (importActual) => ({
  ...(await importActual<typeof import('../../src/cache.js')>()),
  fresh: (_k: string, _t: number, load: () => Promise<unknown>) => load(),
  drop: async () => {},
}));
vi.mock('../../src/geo/eligibility.js', async (importActual) => ({
  ...(await importActual<typeof import('../../src/geo/eligibility.js')>()),
  assertCanTrade: async () => {},
}));
vi.mock('../../src/market/session.js', async (importActual) => ({
  ...(await importActual<typeof import('../../src/market/session.js')>()),
  assertBuyingOpen: () => {},
}));

const REQUEST = '0x' + '5a'.repeat(32);
const MINT = 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh';
const OTHER_MINT = 'XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp';
vi.mock('../../src/xstocks/index.js', async (importActual) => ({
  ...(await importActual<typeof import('../../src/xstocks/index.js')>()),
  buildBuy: async () => ({ requestId: REQUEST, calls: [] }),
  xstockByMint: async () => ({ symbol: 'NVDAx' }),
  relayStatus: async () => ({ status: 'pending', baseTx: null, solanaTx: null }),
}));

let app: FastifyInstance;
const BUYER = '0x' + 'a1'.repeat(20);
const THIEF = '0x' + 'b2'.repeat(20);
const headers: Record<string, Record<string, string>> = {};

async function signIn(address: string, handle: string, solana: string) {
  await pg.query(`insert into users (address, handle, solana_address) values ($1, $2, $3)`, [address, handle, solana]);
  const s = (await app.inject({ method: 'POST', url: '/v1/auth/dev', headers: { 'x-stokd-client': 'mobile' }, payload: { address } })).json();
  headers[address] = { 'x-stokd-client': 'mobile', authorization: `Bearer ${s.token}` };
}

beforeAll(async () => {
  pg = await migratedDb();
  const { drizzle } = await import('drizzle-orm/pglite');
  const schema = await import('../../src/db/schema.js');
  holder.db = drizzle(pg, { schema, casing: 'snake_case' });
  const { buildServer } = await import('../../src/server.js');
  app = await buildServer();
  await app.ready();
  await signIn(BUYER, 'buyer', '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM');
  await signIn(THIEF, 'thief', '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU');
});

afterAll(async () => {
  await app?.close();
  await pg?.close();
});

const record = (address: string, payload: Record<string, string>) => app.inject({ method: 'POST', url: '/v1/xstocks/orders', headers: headers[address], payload });
const orders = async () => (await pg.query<{ request_id: string; amount_in: string; user_id: string }>(`select request_id, amount_in, user_id from xstock_orders`)).rows;

describe('recording a Relay order', () => {
  it('refuses a request id this server never built', async () => {
    const res = await record(BUYER, { requestId: REQUEST, mint: MINT, amountIn: '25000000' });
    expect(res.statusCode).toBe(404);
    expect(res.json().error).toBe('unknown_order');
    expect(await orders()).toEqual([]);
  });

  it('remembers the buy it builds, for that account', async () => {
    const res = await app.inject({ method: 'GET', url: `/v1/xstocks/${MINT}/buy?amount=25000000`, headers: headers[BUYER] });
    expect(res.statusCode).toBe(200);
    expect((await pg.query(`select request_id, amount_in::text, mint from relay_intents`)).rows).toEqual([{ request_id: REQUEST, amount_in: '25000000', mint: MINT }]);
  });

  it('refuses another account recording that buy as theirs', async () => {
    const res = await record(THIEF, { requestId: REQUEST, mint: MINT, amountIn: '25000000' });
    expect(res.statusCode).toBe(404);
    expect(await orders()).toEqual([]);
  });

  it('refuses the buy recorded as another stock', async () => {
    expect((await record(BUYER, { requestId: REQUEST, mint: OTHER_MINT, amountIn: '25000000' })).statusCode).toBe(409);
    expect(await orders()).toEqual([]);
  });

  it('keeps the amount the server quoted, not the one sent with the order', async () => {
    const res = await record(BUYER, { requestId: REQUEST.toUpperCase().replace('0X', '0x'), mint: MINT, amountIn: '9000000000' });
    expect(res.statusCode).toBe(201);
    const rows = await orders();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ request_id: REQUEST, amount_in: '25000000' });
  });
});
