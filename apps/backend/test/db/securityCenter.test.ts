/**
 * Settings > Security end to end, through the real server against the real migrations: every sign-in is logged
 * with its device, each signed-in device is listed and can be signed out alone, Lock my account ends every session
 * and cuts off every AI app, the anti-phishing code is kept and checked, a copied session is logged, and the log
 * itself can't be rewritten.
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
const pushes = vi.hoisted(() => [] as string[]);
vi.mock('../../src/push/expo.js', async (importActual) => ({
  ...(await importActual<typeof import('../../src/push/expo.js')>()),
  notifyUsers: async (key: string) => {
    pushes.push(key);
  },
}));

let app: FastifyInstance;
const WALLET = '0x' + 'e1'.repeat(20);
const OTHER = '0x' + 'e2'.repeat(20);
const IPHONE = 'Stokd/1 CFNetwork/1498.700.2 Darwin/23.6.0';
const ANDROID = 'okhttp/4.12.0';

type Session = { token: string; refreshToken: string; headers: Record<string, string> };

async function signIn(address: string, ua: string): Promise<Session> {
  const res = await app.inject({ method: 'POST', url: '/v1/auth/dev', headers: { 'x-stokd-client': 'mobile', 'user-agent': ua }, payload: { address } });
  expect(res.statusCode).toBe(200);
  const { token, refreshToken } = res.json() as { token: string; refreshToken: string };
  return { token, refreshToken, headers: { 'x-stokd-client': 'mobile', 'user-agent': ua, authorization: `Bearer ${token}` } };
}

const kinds = async (address = WALLET) =>
  (await pg.query<{ kind: string }>(`select kind from security_events where address = $1 order by created_at, id`, [address])).rows.map((r) => r.kind);

beforeAll(async () => {
  pg = await migratedDb();
  const { drizzle } = await import('drizzle-orm/pglite');
  const schema = await import('../../src/db/schema.js');
  holder.db = drizzle(pg, { schema, casing: 'snake_case' });
  const { buildServer } = await import('../../src/server.js');
  app = await buildServer();
  await app.ready();
  await pg.query(`insert into users (address, handle) values ($1, 'guarded'), ($2, 'someone')`, [WALLET, OTHER]);
});

afterAll(async () => {
  await app?.close();
  await pg?.close();
});

describe('the account activity log', () => {
  it('logs each sign-in with the device it came from, and alerts the owner', async () => {
    await signIn(WALLET, IPHONE);
    const { rows } = await pg.query<{ kind: string; device: string }>(`select kind, device from security_events where address = $1`, [WALLET]);
    expect(rows).toEqual([{ kind: 'sign_in', device: 'iPhone app' }]);
    await vi.waitFor(() => expect(pushes.some((k) => k.startsWith('security:sign_in:'))).toBe(true));
  });

  it('shows a person their own entries only, newest first', async () => {
    await signIn(OTHER, ANDROID);
    const me = await signIn(WALLET, ANDROID);
    const res = await app.inject({ method: 'GET', url: '/v1/me/security/events', headers: me.headers });
    expect(res.statusCode).toBe(200);
    const { events } = res.json() as { events: { kind: string; device: string }[] };
    expect(events.map((e) => e.device)).toEqual(['Android app', 'iPhone app']);
    expect(events.every((e) => e.kind === 'sign_in')).toBe(true);
  });

  it('can be added to, never rewritten', async () => {
    await expect(pg.query(`update security_events set kind = 'pin_set' where address = $1`, [WALLET])).rejects.toThrow(/append-only/);
  });

  it('needs a session', async () => {
    expect((await app.inject({ method: 'GET', url: '/v1/me/security/events' })).statusCode).toBe(401);
  });
});

describe('signed-in devices', () => {
  it('lists every live sign-in, marks this one, and signs out one without touching the others', async () => {
    await pg.query(`delete from refresh_tokens where address = $1`, [WALLET]);
    const phone = await signIn(WALLET, IPHONE);
    const tablet = await signIn(WALLET, ANDROID);
    const list = (await app.inject({ method: 'GET', url: '/v1/me/sessions', headers: phone.headers })).json() as {
      sessions: { id: string; device: string; current: boolean }[];
    };
    expect(list.sessions.map((s) => [s.device, s.current])).toEqual([
      ['Android app', false],
      ['iPhone app', true],
    ]);

    const other = list.sessions.find((s) => !s.current)!;
    expect((await app.inject({ method: 'DELETE', url: `/v1/me/sessions/${other.id}`, headers: phone.headers })).statusCode).toBe(204);
    // The signed-out device stops at once, access token and refresh token alike; this one carries on.
    const gone = await app.inject({ method: 'GET', url: '/v1/me/sessions', headers: tablet.headers });
    expect(gone.statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/auth/refresh', headers: { 'x-stokd-client': 'mobile' }, payload: { refreshToken: tablet.refreshToken } })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/v1/me/sessions', headers: phone.headers })).statusCode).toBe(200);
    expect((await kinds()).at(-1)).toBe('session_signed_out');
  });

  it("can't sign out someone else's device", async () => {
    const mine = await signIn(WALLET, IPHONE);
    const theirs = await signIn(OTHER, IPHONE);
    const list = (await app.inject({ method: 'GET', url: '/v1/me/sessions', headers: theirs.headers })).json() as { sessions: { id: string }[] };
    const res = await app.inject({ method: 'DELETE', url: `/v1/me/sessions/${list.sessions[0]!.id}`, headers: mine.headers });
    expect(res.statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/v1/me/sessions', headers: theirs.headers })).statusCode).toBe(200);
  });

  it('keeps the device and sign-in time through refreshes', async () => {
    await pg.query(`delete from refresh_tokens where address = $1`, [WALLET]);
    const s = await signIn(WALLET, IPHONE);
    const before = (await pg.query<{ signed_in_at: Date }>(`select signed_in_at from refresh_tokens where address = $1`, [WALLET])).rows[0]!;
    const res = await app.inject({ method: 'POST', url: '/auth/refresh', headers: { 'x-stokd-client': 'mobile' }, payload: { refreshToken: s.refreshToken } });
    expect(res.statusCode).toBe(200);
    const rows = (await pg.query<{ device: string; signed_in_at: Date }>(`select device, signed_in_at from refresh_tokens where address = $1`, [WALLET])).rows;
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.device === 'iPhone app' && r.signed_in_at.getTime() === before.signed_in_at.getTime())).toBe(true);
  });

  it('logs a copied session (a refresh token used twice) and alerts the owner', async () => {
    const s = await signIn(WALLET, IPHONE);
    const refresh = (t: string) => app.inject({ method: 'POST', url: '/auth/refresh', headers: { 'x-stokd-client': 'mobile' }, payload: { refreshToken: t } });
    expect((await refresh(s.refreshToken)).statusCode).toBe(200);
    expect((await refresh(s.refreshToken)).statusCode).toBe(401);
    expect(await kinds()).toContain('session_stolen');
    await vi.waitFor(() => expect(pushes.some((k) => k.startsWith('security:session_stolen:'))).toBe(true));
  });
});

describe('lock my account', () => {
  it('signs out every device and cuts off every AI app at once', async () => {
    const a = await signIn(WALLET, IPHONE);
    const b = await signIn(WALLET, ANDROID);
    await pg.query(`insert into oauth_clients (id, name, redirect_uris) values ('lock-client', 'Claude', '["https://x.test/cb"]') on conflict do nothing`);
    await pg.query(`insert into agent_connections (address, client_id, client_name, refresh_hash) values ($1, 'lock-client', 'Claude', 'lock-hash')`, [WALLET]);
    // An AI app of someone else is left alone.
    await pg.query(`insert into agent_connections (address, client_id, client_name, refresh_hash) values ($1, 'lock-client', 'Claude', 'other-hash')`, [OTHER]);

    // Sessions issued in the same second as the lock count as before it (whole-second iat).
    const res = await app.inject({ method: 'POST', url: '/v1/me/lock', headers: a.headers });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ locked: true, agentsCut: 1 });

    for (const s of [a, b]) expect((await app.inject({ method: 'GET', url: '/v1/me/sessions', headers: s.headers })).statusCode).toBe(401);
    const live = await pg.query<{ address: string }>(`select address from agent_connections where revoked_at is null`);
    expect(live.rows.map((r) => r.address)).toEqual([OTHER]);
    expect((await kinds()).at(-1)).toBe('account_locked');
    await vi.waitFor(() => expect(pushes.some((k) => k.startsWith('security:account_locked:'))).toBe(true));
  });
});

describe('the anti-phishing code', () => {
  it('is set, read back and removed, each change logged and alerted', async () => {
    // A session from after the lock above (cutoffs are whole seconds).
    await new Promise((r) => setTimeout(r, 1100));
    const s = await signIn(WALLET, IPHONE);
    const put = (code: unknown) => app.inject({ method: 'PUT', url: '/v1/me/anti-phishing-code', headers: s.headers, payload: { code } });
    const get = async () => (await app.inject({ method: 'GET', url: '/v1/me/anti-phishing-code', headers: s.headers })).json();

    expect(await get()).toEqual({ code: null });
    for (const bad of ['abc', 'has space', '<script>', 'x'.repeat(21), 42]) expect((await put(bad)).statusCode).toBe(400);
    expect((await put('Gold2026')).statusCode).toBe(200);
    expect(await get()).toEqual({ code: 'Gold2026' });
    expect((await put(null)).statusCode).toBe(200);
    expect(await get()).toEqual({ code: null });
    expect((await kinds()).slice(-2)).toEqual(['anti_phishing_set', 'anti_phishing_removed']);
    await vi.waitFor(() => expect(pushes.some((k) => k.startsWith('security:anti_phishing_removed:'))).toBe(true));
  });

  it('is refused by the database when malformed, whatever the route lets through', async () => {
    await expect(pg.query(`update users set anti_phishing_code = 'no spaces allowed' where address = $1`, [WALLET])).rejects.toThrow(
      /users_anti_phishing_code_format/,
    );
  });
});
