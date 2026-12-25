/**
 * Private portfolios against the real migrations: once someone makes theirs private, nobody else sees their
 * holdings, amounts, history or ranking, signed in or not, while they still see all of it themselves.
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
  shared: (_k: string, _t: unknown, load: () => Promise<unknown>) => load(),
  drop: async () => {},
  forget: async () => {},
}));
// Every candidate holds one whole token on chain.
vi.mock('../../src/chain/market.js', async (importActual) => ({
  ...(await importActual<typeof import('../../src/chain/market.js')>()),
  marketClient: { multicall: async ({ contracts }: { contracts: unknown[] }) => contracts.map(() => ({ status: 'success', result: 10n ** 18n })) },
}));

const ADA = '0x' + 'a1'.repeat(20);
const BOLA = '0x' + 'b2'.repeat(20);
const STOCK = '0x' + 'c3'.repeat(20);
let app: FastifyInstance;
const auth: Record<string, Record<string, string>> = {};

beforeAll(async () => {
  pg = await migratedDb();
  const { drizzle } = await import('drizzle-orm/pglite');
  const schema = await import('../../src/db/schema.js');
  holder.db = drizzle(pg, { schema, casing: 'snake_case' });
  const { buildServer } = await import('../../src/server.js');
  app = await buildServer();
  await app.ready();

  await pg.query(`insert into users (address, handle, country) values ($1, 'ada', 'GH'), ($2, 'bola', 'NG')`, [ADA, BOLA]);
  // No price feed: nothing here reads a price from the chain.
  await pg.query(`insert into stocks (chain_id, address, symbol, name, decimals, total_supply) values (8453, $1, 'AAPLc', 'Apple', 18, 1000)`, [STOCK]);
  await pg.query(
    `insert into squads (chain_id, squad_id, creator, stock, seats, seat_price, deadline, status, seats_taken, created_tx, created_at)
     values (8453, 1, $1, $2, 1, 10000000, now() + interval '1 day', 'filled', 1, '0xtx', now())`,
    [ADA, STOCK],
  );
  await pg.query(`insert into seats (chain_id, squad_id, member, payer, amount, shares, tx_hash, taken_at) values (8453, 1, $1, $1, 10000000, '1000000000000000000', '0xtx', now())`, [ADA]);
  for (const a of [ADA, BOLA]) {
    const s = (await app.inject({ method: 'POST', url: '/v1/auth/dev', headers: { 'x-stokd-client': 'mobile' }, payload: { address: a } })).json();
    auth[a] = { 'x-stokd-client': 'mobile', authorization: `Bearer ${s.token}` };
  }
});

afterAll(async () => {
  await app?.close();
  await pg?.close();
});

const portfolio = (headers: Record<string, string> = {}) => app.inject({ method: 'GET', url: '/v1/users/ada/portfolio', headers }).then((r) => r.json());
const history = (headers: Record<string, string> = {}) => app.inject({ method: 'GET', url: '/v1/users/ada/portfolio/history', headers }).then((r) => r.json());
const ranked = async () => (await app.inject({ method: 'GET', url: '/v1/users/recommended' })).json().users.map((u: { handle: string }) => u.handle);
const holders = async () => (await app.inject({ method: 'GET', url: `/v1/stocks/${STOCK}/holders` })).json().holders.map((h: { handle: string }) => h.handle);
const setPublic = (value: boolean) => app.inject({ method: 'PUT', url: '/v1/me/portfolio-visibility', headers: auth[ADA], payload: { public: value } });

describe('portfolio visibility', () => {
  it('is public by default, to anyone', async () => {
    const p = await portfolio();
    expect(p).toMatchObject({ private: false, invested: '10000000', user: { handle: 'ada', country: 'GH' } });
    expect(p.holdings).toHaveLength(1);
    expect(await ranked()).toContain('ada');
    expect(await holders()).toContain('ada');
  });

  it('can be made private, and the account says so', async () => {
    expect((await setPublic(false)).json()).toEqual({ public: false });
    const me = (await app.inject({ method: 'GET', url: '/v1/me', headers: auth[ADA] })).json();
    expect(me.user.portfolioPublic).toBe(false);
  });

  it('then shows nobody else the money: not signed out, not signed in as someone else', async () => {
    for (const headers of [{}, auth[BOLA]!]) {
      const p = await portfolio(headers);
      expect(p).toEqual({ user: { address: ADA, handle: 'ada', avatar: null, joinedAt: expect.any(String) }, private: true, holdings: [], invested: '0', openSeats: 0, performance: null });
      expect(await history(headers)).toEqual({ range: '24h', points: [], private: true });
    }
    expect(await ranked()).not.toContain('ada');
    expect(await holders()).not.toContain('ada');
  });

  it('still shows the owner everything', async () => {
    const p = await portfolio(auth[ADA]);
    expect(p).toMatchObject({ private: true, invested: '10000000' });
    expect(p.holdings).toHaveLength(1);
    expect((await history(auth[ADA])).private).toBeUndefined();
  });

  it('can be made public again', async () => {
    await setPublic(true);
    expect((await portfolio()).invested).toBe('10000000');
    expect(await ranked()).toContain('ada');
  });

  it('only takes a yes or no', async () => {
    expect((await app.inject({ method: 'PUT', url: '/v1/me/portfolio-visibility', headers: auth[ADA], payload: { public: 'no' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'PUT', url: '/v1/me/portfolio-visibility', payload: { public: false } })).statusCode).toBe(401);
  });
});
