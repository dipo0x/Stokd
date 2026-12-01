/**
 * The admin dashboard API (routes/admin.ts) against the real migrations, in an in-process Postgres: who gets in,
 * and that every list, filter, sort and the overview / chart / system queries run and count what they should.
 */
import type { PGlite } from '@electric-sql/pglite';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { migratedDb } from './migrations.js';

const ADMIN = '0x' + 'a1'.repeat(20);
const BY_EMAIL = '0x' + 'b2'.repeat(20);
const NOBODY = '0x' + 'c3'.repeat(20);
process.env.ADMIN_ADDRESSES = `${ADMIN}, not-an-address`;
process.env.ADMIN_EMAILS = 'Boss@Stokd.test';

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
// No cache: the session cutoff is read from the database each time.
vi.mock('../../src/cache.js', () => ({ fresh: (_k: string, _t: number, load: () => Promise<unknown>) => load(), drop: async () => {} }));

let app: FastifyInstance;
let issueSession: (a: `0x${string}`) => Promise<string>;
const tokens: Record<string, string> = {};

const STOCK = '0x' + '5'.repeat(40);
const STOCK2 = '0x' + '6'.repeat(40);

beforeAll(async () => {
  pg = await migratedDb();
  const { drizzle } = await import('drizzle-orm/pglite');
  const schema = await import('../../src/db/schema.js');
  holder.db = drizzle(pg, { schema, casing: 'snake_case' });

  ({ issueSession } = await import('../../src/auth/session.js'));
  const { adminRoutes } = await import('../../src/routes/admin.js');
  const { HttpError } = await import('../../src/http.js');
  app = Fastify();
  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof HttpError) return reply.code(err.status).send({ error: err.code, message: err.message });
    return reply.code(500).send({ error: 'internal', message: String((err as Error).message) });
  });
  await app.register(adminRoutes);
  await app.ready();
  for (const a of [ADMIN, BY_EMAIL, NOBODY]) tokens[a] = await issueSession(a as `0x${string}`);

  // People: the admin, an admin by email, and three customers made over the last few days.
  const user = async (address: string, extra: Record<string, unknown> = {}) => {
    const cols = ['address', ...Object.keys(extra)];
    const vals = [address, ...Object.values(extra)];
    const { rows } = await pg.query<{ id: string }>(
      `insert into users (${cols.map((c) => `"${c}"`).join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')}) returning id`,
      vals,
    );
    return rows[0]!.id;
  };
  await user(ADMIN, { handle: 'admin', email: 'admin@stokd.test' });
  await user(BY_EMAIL, { handle: 'boss', email: 'boss@stokd.test' });
  const ada = await user('0x' + '01'.repeat(20), { handle: 'ada', email: 'ada@example.com', country: 'NG', signup_source: 'ios', not_us_person_at: new Date() });
  await user('0x' + '02'.repeat(20), { handle: 'bola', country: 'GH', signup_source: 'web', created_at: new Date(Date.now() - 3 * 86400_000) });
  await user('0x' + '03'.repeat(20), { signup_source: 'android', created_at: new Date(Date.now() - 40 * 86400_000) });

  await pg.query(`insert into stocks (chain_id, address, symbol, name, decimals, price_feed, total_supply) values
    (8453, $1, 'AAPLc', 'Apple', 18, $3, 1000), (8453, $2, 'TSLAc', 'Tesla', 18, null, 0)`, [STOCK, STOCK2, '0x' + '7'.repeat(40)]);

  // Two squads on AAPL: one filled by ada (seat covered by bola), one open and past its deadline.
  await pg.query(`insert into squads (chain_id, squad_id, creator, stock, seats, seat_price, deadline, status, seats_taken, usdc_in, created_tx, created_at)
    values (8453, 1, $1, $2, 2, 10000000, now() + interval '1 day', 'filled', 2, 20000000, '0xtx1', now() - interval '2 days'),
           (8453, 2, $1, $2, 4, 5000000, now() - interval '1 hour', 'open', 1, null, '0xtx2', now() - interval '1 day')`, ['0x' + '01'.repeat(20), STOCK]);
  await pg.query(`insert into seats (chain_id, squad_id, member, payer, amount, tx_hash, taken_at) values
    (8453, 1, $1, $1, 10000000, '0xs1', now() - interval '2 days'),
    (8453, 1, $2, $1, 10000000, '0xs2', now() - interval '2 days'),
    (8453, 2, $1, $1, 5000000, '0xs3', now() - interval '1 day')`, ['0x' + '01'.repeat(20), '0x' + '02'.repeat(20)]);

  await pg.query(`insert into xstock_orders (request_id, user_id, symbol, mint, amount_in, status, issuer, origin, created_at) values
    ('0xr1', $1, 'NVDAx', 'MINT1', 25000000, 'success', 'xstocks', 'web', now()),
    ('0xr2', $1, 'MSFTon', 'MINT2', 7000000, 'failure', 'ondo', 'phone', now() - interval '3 hours')`, [ada]);
  await pg.query(`insert into oauth_clients (id, name, redirect_uris) values ('c1', 'Claude', '[]')`);
  await pg.query(`insert into agent_connections (address, client_id, client_name, refresh_hash, last_used_at) values ($1, 'c1', 'Claude', 'h1', now())`, ['0x' + '01'.repeat(20)]);
  await pg.query(`insert into passkeys (id, address, public_key, last_used_at) values ('pk1', $1, 'k', now())`, ['0x' + '01'.repeat(20)]);
  await pg.query(`insert into price_alerts (user_id, stock, direction, target) values ($1, $2, 'above', 300)`, [ada, STOCK]);
});

afterAll(async () => {
  await app?.close();
  await pg?.close();
});

async function get(url: string, as = ADMIN) {
  const r = await app.inject({ method: 'GET', url, headers: tokens[as] ? { authorization: `Bearer ${tokens[as]}` } : {} });
  return { status: r.statusCode, body: r.json() };
}

describe('who gets in', () => {
  it('turns away no session, and a session that is not an admin', async () => {
    expect((await app.inject({ method: 'GET', url: '/v1/admin/me' })).statusCode).toBe(401);
    const r = await get('/v1/admin/me', NOBODY);
    expect(r.status).toBe(403);
    expect(r.body.error).toBe('not_admin');
  });
  it('lets in an admin wallet, and a wallet whose account email is an admin email (any case)', async () => {
    expect((await get('/v1/admin/me')).body).toEqual({ admin: true, address: ADMIN });
    expect((await get('/v1/admin/me', BY_EMAIL)).status).toBe(200);
  });
});

describe('overview and charts', () => {
  it('counts people, squads, seats, orders and agents', async () => {
    const { status, body } = await get('/v1/admin/overview');
    expect(status).toBe(200);
    const k = body.kpis;
    expect(k.users_total).toBe(5);
    expect(k.users_7d).toBe(4);
    expect(k.users_prev_30d).toBe(1);
    expect(k.squads_total).toBe(2);
    expect(k.squads_overdue).toBe(1);
    expect(k.seats_total).toBe(3);
    expect(k.seat_holders).toBe(2);
    expect(k.investors).toBe(2);
    expect(k.seat_volume).toBe('25000000');
    expect(k.orders_success).toBe(1);
    expect(k.orders_volume).toBe('25000000');
    expect(k.agents_active).toBe(1);
    expect(k.stocks_with_feed).toBe(1);
    expect(body.sources.find((s: { key: string }) => s.key === 'ios').n).toBe(1);
    expect(body.topStocks[0].symbol).toBe('AAPLc');
  });
  it('gives one point per day, with the people from before the window', async () => {
    const { body } = await get('/v1/admin/timeseries?days=30');
    expect(body.series).toHaveLength(30);
    expect(body.usersBefore).toBe(1);
    expect(body.series.reduce((s: number, d: { users: number }) => s + d.users, 0)).toBe(4);
    expect((await get('/v1/admin/timeseries?days=13')).status).toBe(400);
  });
});

describe('users', () => {
  it('pages, totals and sorts by money in', async () => {
    const { body } = await get('/v1/admin/users?sort=invested&dir=desc&pageSize=10');
    expect(body.total).toBe(5);
    expect(body.rows[0].handle).toBe('ada');
    expect(body.rows[0].invested).toBe('15000000');
    expect(body.rows[0].ordered).toBe('25000000');
    expect(body.rows[0].agents).toBe(1);
    expect(body.rows[0].passkeys).toBe(1);
    expect(body.rows[0]).not.toHaveProperty('pin_hash');
  });
  it('searches and filters', async () => {
    expect((await get('/v1/admin/users?q=@ad')).body.rows.map((r: { handle: string }) => r.handle).sort()).toEqual(['ada', 'admin']);
    expect((await get('/v1/admin/users?q=100%25')).body.total).toBe(0);
    expect((await get('/v1/admin/users?source=unknown')).body.total).toBe(2);
    expect((await get('/v1/admin/users?country=ng&eligible=yes&invested=yes&passkey=yes&agent=yes')).body.total).toBe(1);
    expect((await get('/v1/admin/users?email=no&profile=no')).body.total).toBe(1);
  });
  it('refuses a sort column it does not know', async () => {
    expect((await get('/v1/admin/users?sort=pin_hash')).status).toBe(400);
    expect((await get('/v1/admin/users?pageSize=7')).status).toBe(400);
  });
  it('shows one person in full', async () => {
    const ada = (await get('/v1/admin/users?q=ada')).body.rows[0];
    const { body } = await get(`/v1/admin/users/${ada.id}`);
    expect(body.user.handle).toBe('ada');
    expect(body.user).not.toHaveProperty('pin_hash');
    expect(body.seats).toHaveLength(3); // two as member, one paid for bola
    expect(body.created).toHaveLength(2);
    expect(body.orders).toHaveLength(2);
    expect(body.alerts[0].symbol).toBe('AAPLc');
    expect((await get('/v1/admin/users/00000000-0000-0000-0000-000000000000')).status).toBe(404);
  });
});

describe('squads, seats, orders, stocks, agents, system', () => {
  it('lists squads with every sort and the overdue filter', async () => {
    for (const s of ['created', 'deadline', 'price', 'seats', 'fill', 'size', 'raised', 'symbol', 'messages']) {
      const r = await get(`/v1/admin/squads?sort=${s}&dir=asc`);
      expect(r.status, s).toBe(200);
      expect(r.body.total).toBe(2);
    }
    const overdue = await get('/v1/admin/squads?status=overdue');
    expect(overdue.body.rows.map((r: { id: string }) => r.id)).toEqual(['2']);
    expect((await get('/v1/admin/squads?q=1')).body.rows.map((r: { id: string }) => r.id)).toContain('1');
  });
  it('lists seats, including ones a friend paid for', async () => {
    expect((await get('/v1/admin/seats?covered=yes')).body.total).toBe(1);
    expect((await get('/v1/admin/seats?status=filled&sort=amount')).body.total).toBe(2);
  });
  it('lists orders by status and issuer', async () => {
    expect((await get('/v1/admin/orders?status=success&issuer=xstocks&origin=web')).body.total).toBe(1);
    expect((await get('/v1/admin/orders?sort=amount&dir=asc')).body.rows[0].request_id).toBe('0xr2');
  });
  it('lists stocks with squad volume, and every sort', async () => {
    for (const s of ['symbol', 'name', 'supply', 'squads', 'volume', 'alerts', 'created', 'redeemed', 'firstMint']) {
      expect((await get(`/v1/admin/stocks?sort=${s}`)).status, s).toBe(200);
    }
    const { body } = await get('/v1/admin/stocks?feed=yes&minted=yes');
    expect(body.total).toBe(1);
    expect(body.rows[0]).toMatchObject({ symbol: 'AAPLc', squads: 2, open_squads: 1, alerts: 1 });
    expect((await get('/v1/admin/stocks?squads=no')).body.rows[0].symbol).toBe('TSLAc');
  });
  it('lists agent connections', async () => {
    const { body } = await get('/v1/admin/agents?status=active&q=claude');
    expect(body.total).toBe(1);
    expect(body.rows[0].handle).toBe('ada');
  });
  it('reports queues and table sizes', async () => {
    const { status, body } = await get('/v1/admin/system');
    expect(status).toBe(200);
    expect(body.queues).toHaveProperty('push_pending');
    expect(body.tables.length).toBeGreaterThan(5);
  });
});
