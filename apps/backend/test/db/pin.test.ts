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
const pushes = vi.hoisted(() => [] as string[]);
vi.mock('../../src/push/expo.js', async (importActual) => ({
  ...(await importActual<typeof import('../../src/push/expo.js')>()),
  notifyUsers: async (key: string) => {
    pushes.push(key);
  },
}));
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

// A new IP per guess: the per-IP rate limit is not what these tests are about.
let ip = 0;
const verify = (pin: string) => app.inject({ method: 'POST', url: '/v1/me/pin/verify', headers: auth, payload: { pin }, remoteAddress: `10.1.0.${++ip % 250}` });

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

describe('clearing wrong tries without the PIN', () => {
  const reset = () => app.inject({ method: 'POST', url: '/v1/me/pin/reset-tries', headers: auth });
  const tries = async () => (await pg.query<{ pin_tries: number }>('select pin_tries from users where address = $1', [WALLET])).rows[0]!.pin_tries;

  it('changes nothing, and uses up nothing, when there are no wrong tries', async () => {
    await app.inject({ method: 'PUT', url: '/v1/me/pin', headers: auth, payload: { pin: '4821' } });
    for (let i = 0; i < 3; i++) expect((await reset()).statusCode).toBe(204);
    const { rows } = await pg.query<{ pin_reset_at: Date | null }>('select pin_reset_at from users where address = $1', [WALLET]);
    expect(rows[0]!.pin_reset_at).toBeNull();
  });

  it('clears them once a day, so a session alone gets about 10 guesses a day', async () => {
    for (let i = 0; i < 5; i++) await verify(String(2000 + i));
    expect((await verify('2005')).statusCode).toBe(423);
    expect((await reset()).statusCode).toBe(204);
    expect(await tries()).toBe(0);
    for (let i = 0; i < 5; i++) await verify(String(3000 + i));
    const again = await reset();
    expect(again.statusCode).toBe(429);
    expect(again.json().error).toBe('pin_reset_wait');
    expect((await verify('4821')).statusCode).toBe(423);
  });

  it('clears them again a day later', async () => {
    await pg.query(`update users set pin_reset_at = now() - interval '25 hours' where address = $1`, [WALLET]);
    expect((await reset()).statusCode).toBe(204);
    expect((await verify('4821')).json()).toEqual({ ok: true, left: 5 });
  });

  it('tells the person when an existing PIN is changed, not when the first one is set, and logs both', async () => {
    const pinPushes = () => pushes.filter((k) => k.startsWith('security:pin_changed:'));
    const kinds = async () =>
      (await pg.query<{ kind: string }>(`select kind from security_events where address = $1 and kind like 'pin_%' order by created_at`, [WALLET])).rows.map((r) => r.kind);
    const before = pinPushes().length;
    await app.inject({ method: 'PUT', url: '/v1/me/pin', headers: auth, payload: { pin: '1357' } });
    await vi.waitFor(() => expect(pinPushes()).toHaveLength(before + 1));
    await pg.query(`update users set pin_hash = null where address = $1`, [WALLET]);
    await app.inject({ method: 'PUT', url: '/v1/me/pin', headers: auth, payload: { pin: '2468' } });
    await new Promise((r) => setTimeout(r, 50));
    expect(pinPushes()).toHaveLength(before + 1);
    expect((await kinds()).slice(-2)).toEqual(['pin_changed', 'pin_set']);
    // Clearing wrong tries with Face ID is logged and alerted too.
    expect((await kinds())).toContain('pin_tries_reset');
    await vi.waitFor(() => expect(pushes.some((k) => k.startsWith('security:pin_tries_reset:'))).toBe(true));
  });
});

describe('a PIN hashed before the key split', () => {
  it('is hashed again with the current pepper the next time it is entered right', async () => {
    const { createHmac, scryptSync } = await import('node:crypto');
    const salt = Buffer.alloc(16, 3);
    const peppered = createHmac('sha256', process.env.JWT_SECRET!).update('stokd-pin:9753').digest('hex');
    const legacy = `${salt.toString('hex')}:${scryptSync(peppered, salt, 32).toString('hex')}`;
    await pg.query(`update users set pin_hash = $2, pin_tries = 0 where address = $1`, [WALLET, legacy]);
    expect((await verify('9753')).json()).toEqual({ ok: true, left: 5 });
    const { rows } = await pg.query<{ pin_hash: string }>('select pin_hash from users where address = $1', [WALLET]);
    expect(rows[0]!.pin_hash).toMatch(/^v2:[0-9a-f]{8}:/);
    expect((await verify('9753')).json()).toEqual({ ok: true, left: 5 });
  });
});
