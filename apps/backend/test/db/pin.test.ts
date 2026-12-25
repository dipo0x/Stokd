/**
 * The account PIN's lockout (routes/users.ts) against the real migrations: wrong guesses sent all at once must
 * not get past MAX_PIN_TRIES, and a locked PIN stays locked even for the right one.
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

let app: FastifyInstance;
let auth: Record<string, string>;
const WALLET = '0x' + 'ef'.repeat(20);

beforeAll(async () => {
  pg = await migratedDb();
  const { drizzle } = await import('drizzle-orm/pglite');
  const schema = await import('../../src/db/schema.js');
  holder.db = drizzle(pg, { schema, casing: 'snake_case' });
  const { buildServer } = await import('../../src/server.js');
  app = await buildServer();
  await app.ready();
  await pg.query(`insert into users (address, handle) values ($1, 'pinner')`, [WALLET]);
  const s = (await app.inject({ method: 'POST', url: '/v1/auth/dev', headers: { 'x-stokd-client': 'mobile' }, payload: { address: WALLET } })).json();
  auth = { 'x-stokd-client': 'mobile', authorization: `Bearer ${s.token}` };
});

afterAll(async () => {
  await app?.close();
  await pg?.close();
});

const verify = (pin: string) => app.inject({ method: 'POST', url: '/v1/me/pin/verify', headers: auth, payload: { pin } });

describe('PIN lockout', () => {
  it('a burst of parallel wrong guesses gets no more than 5 checks', async () => {
    expect((await app.inject({ method: 'PUT', url: '/v1/me/pin', headers: auth, payload: { pin: '4821' } })).statusCode).toBe(200);
    const guesses = await Promise.all(Array.from({ length: 15 }, (_, i) => verify(String(1000 + i))));
    const checked = guesses.filter((r) => r.statusCode === 200);
    expect(checked.length).toBe(5);
    expect(checked.every((r) => r.json().ok === false)).toBe(true);
    expect(guesses.filter((r) => r.statusCode === 423).length).toBe(10);
  });

  it('stays locked, even for the right PIN', async () => {
    expect((await verify('4821')).statusCode).toBe(423);
  });

  it('a right PIN within the tries resets the count', async () => {
    await app.inject({ method: 'PUT', url: '/v1/me/pin', headers: auth, payload: { pin: '4821' } });
    expect((await verify('0000')).json()).toEqual({ ok: false, left: 4 });
    expect((await verify('4821')).json()).toEqual({ ok: true, left: 5 });
    const { rows } = await pg.query<{ pin_tries: number }>('select pin_tries from users where address = $1', [WALLET]);
    expect(rows[0]!.pin_tries).toBe(0);
  });
});
