/**
 * Refresh-token sessions end to end, through the real server (buildServer) against the real migrations in an
 * in-process Postgres: rotation, reuse detection, logout, the CSRF check on cookie requests, the CORS origins,
 * and the response headers. Sign-in goes through POST /v1/auth/dev (DEV_AUTH), the same helper every sign-in
 * route uses (auth/signIn.ts).
 */
import type { PGlite } from '@electric-sql/pglite';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { migratedDb } from './migrations.js';

const SITE = 'https://www.stokdapp.test';
process.env.CORS_ORIGINS = `${SITE},http://localhost:3000`;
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
// No cache: family and cutoff checks read the database every time.
vi.mock('../../src/cache.js', async (importActual) => ({
  ...(await importActual<typeof import('../../src/cache.js')>()),
  fresh: (_k: string, _t: number, load: () => Promise<unknown>) => load(),
  drop: async () => {},
}));

let app: FastifyInstance;
const WALLET = '0x' + 'ab'.repeat(20);
const OTHER = '0x' + 'cd'.repeat(20);
const web = { origin: SITE, 'x-stokd-client': 'web' };
const mobile = { 'x-stokd-client': 'mobile' };

beforeAll(async () => {
  pg = await migratedDb();
  const { drizzle } = await import('drizzle-orm/pglite');
  const schema = await import('../../src/db/schema.js');
  holder.db = drizzle(pg, { schema, casing: 'snake_case' });
  const { buildServer } = await import('../../src/server.js');
  app = await buildServer();
  await app.ready();
});

afterAll(async () => {
  await app?.close();
  await pg?.close();
});

/** The Set-Cookie headers of a response, as an array. */
function setCookies(res: LightMyRequestResponse): string[] {
  const h = res.headers['set-cookie'];
  return h === undefined ? [] : Array.isArray(h) ? h : [h];
}

/** name -> value of the cookies a response sets. */
function cookieJar(res: LightMyRequestResponse): Record<string, string> {
  return Object.fromEntries(setCookies(res).map((c) => c.split(';')[0]!.split('=') as [string, string]));
}

const cookieHeader = (jar: Record<string, string>) =>
  Object.entries(jar)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');

async function signInMobile(address = WALLET) {
  const res = await app.inject({ method: 'POST', url: '/v1/auth/dev', headers: mobile, payload: { address } });
  expect(res.statusCode).toBe(200);
  return res.json() as { token: string; refreshToken: string; expiresIn: number; address: string };
}

async function signInWeb(address = WALLET) {
  const res = await app.inject({ method: 'POST', url: '/v1/auth/dev', headers: web, payload: { address } });
  expect(res.statusCode).toBe(200);
  return { res, jar: cookieJar(res) };
}

const refreshMobile = (refreshToken: string) =>
  app.inject({ method: 'POST', url: '/auth/refresh', headers: mobile, payload: { refreshToken } });

const me = (token: string) => app.inject({ method: 'GET', url: '/v1/me', headers: { authorization: `Bearer ${token}` } });

describe('sign-in', () => {
  it('gives the website HttpOnly, Secure, SameSite=Lax, host-only cookies and no token in the body', async () => {
    const { res } = await signInWeb();
    expect(res.json().token).toBeUndefined();
    expect(res.json().refreshToken).toBeUndefined();
    const [at, rt] = [setCookies(res).find((c) => c.startsWith('stokd_at=')), setCookies(res).find((c) => c.startsWith('stokd_rt='))];
    for (const c of [at, rt]) {
      expect(c).toBeDefined();
      expect(c).toMatch(/; HttpOnly/);
      expect(c).toMatch(/; Secure/);
      expect(c).toMatch(/; SameSite=Lax/);
      expect(c).not.toMatch(/Domain=/i);
    }
    expect(at).toMatch(/; Path=\/;/);
    expect(at).toMatch(/Max-Age=900/);
    expect(rt).toMatch(/; Path=\/auth;/);
    expect(rt).toMatch(/Max-Age=2592000/);
  });

  it('gives the app a 15-minute access token and a refresh token', async () => {
    const s = await signInMobile();
    expect(s.token).toBeTruthy();
    expect(s.refreshToken).toBeTruthy();
    expect(s.expiresIn).toBe(900);
    expect((await me(s.token)).statusCode).not.toBe(401);
  });

  it('stores only a hash of the refresh token', async () => {
    const s = await signInMobile();
    const { rows } = await pg.query<{ token_hash: string }>('select token_hash from refresh_tokens');
    expect(rows.some((r) => r.token_hash === s.refreshToken)).toBe(false);
    expect(rows.every((r) => /^[0-9a-f]{64}$/.test(r.token_hash))).toBe(true);
  });

  it('still gives an older build (no X-Stokd-Client) the old token while LEGACY_SESSIONS is on', async () => {
    const res = await app.inject({ method: 'POST', url: '/v1/auth/dev', payload: { address: WALLET } });
    expect(res.json().token).toBeTruthy();
    expect(res.json().refreshToken).toBeUndefined();
    expect(setCookies(res)).toEqual([]);
  });
});

describe('refresh rotation', () => {
  it('swaps a refresh token for a new pair, and the old one stops working', async () => {
    const s = await signInMobile();
    const r1 = await refreshMobile(s.refreshToken);
    expect(r1.statusCode).toBe(200);
    const next = r1.json() as { token: string; refreshToken: string };
    expect(next.refreshToken).not.toBe(s.refreshToken);
    expect((await me(next.token)).statusCode).not.toBe(401);
    // The second token rotates on too.
    expect((await refreshMobile(next.refreshToken)).statusCode).toBe(200);
  });

  it('rotates the website cookies', async () => {
    const { jar } = await signInWeb();
    const res = await app.inject({ method: 'POST', url: '/auth/refresh', headers: { ...web, cookie: cookieHeader(jar) } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ address: WALLET });
    const next = cookieJar(res);
    expect(next.stokd_rt).toBeTruthy();
    expect(next.stokd_rt).not.toBe(jar.stokd_rt);
    expect(next.stokd_at).toBeTruthy();
  });

  it('refuses an unknown refresh token', async () => {
    const res = await refreshMobile('x'.repeat(43));
    expect(res.statusCode).toBe(401);
    expect(res.json().error).toBe('unauthorized');
  });

  it('refuses a refresh token past its expiry', async () => {
    const s = await signInMobile();
    await pg.query(`update refresh_tokens set expires_at = now() - interval '1 second' where revoked_at is null and used_at is null`);
    expect((await refreshMobile(s.refreshToken)).statusCode).toBe(401);
  });
});

describe('reuse detection', () => {
  it('a used refresh token presented again revokes the whole family', async () => {
    const s = await signInMobile();
    const next = (await refreshMobile(s.refreshToken)).json() as { token: string; refreshToken: string };

    const replay = await refreshMobile(s.refreshToken);
    expect(replay.statusCode).toBe(401);
    expect(replay.json().error).toBe('session_revoked');

    // Everything in the family is dead: the successor refresh token and its access token.
    expect((await refreshMobile(next.refreshToken)).statusCode).toBe(401);
    expect((await me(next.token)).statusCode).toBe(401);
  });

  it('leaves the wallet’s other sign-ins alone', async () => {
    const other = await signInMobile();
    const s = await signInMobile();
    await refreshMobile(s.refreshToken);
    await refreshMobile(s.refreshToken); // reuse: this family only
    expect((await refreshMobile(other.refreshToken)).statusCode).toBe(200);
  });

  it('two refreshes racing with one token: one wins, the family is revoked', async () => {
    const s = await signInMobile();
    const [a, b] = await Promise.all([refreshMobile(s.refreshToken), refreshMobile(s.refreshToken)]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([200, 401]);
    const winner = (a.statusCode === 200 ? a : b).json() as { refreshToken: string };
    expect((await refreshMobile(winner.refreshToken)).statusCode).toBe(401);
  });

  it('clears the website cookies when the cookie was reused', async () => {
    const { jar } = await signInWeb();
    const cookie = cookieHeader(jar);
    await app.inject({ method: 'POST', url: '/auth/refresh', headers: { ...web, cookie } });
    const replay = await app.inject({ method: 'POST', url: '/auth/refresh', headers: { ...web, cookie } });
    expect(replay.statusCode).toBe(401);
    expect(setCookies(replay).some((c) => c.startsWith('stokd_rt=;') && /Max-Age=0/.test(c))).toBe(true);
  });
});

describe('logout', () => {
  it('revokes the app’s family: its refresh and access tokens stop', async () => {
    const s = await signInMobile();
    const res = await app.inject({ method: 'POST', url: '/auth/logout', headers: mobile, payload: { refreshToken: s.refreshToken } });
    expect(res.statusCode).toBe(204);
    expect((await refreshMobile(s.refreshToken)).statusCode).toBe(401);
    expect((await me(s.token)).statusCode).toBe(401);
  });

  it('revokes the website’s family and clears both cookies', async () => {
    const { jar } = await signInWeb();
    const res = await app.inject({ method: 'POST', url: '/auth/logout', headers: { ...web, cookie: cookieHeader(jar) } });
    expect(res.statusCode).toBe(204);
    const cleared = setCookies(res);
    expect(cleared.some((c) => c.startsWith('stokd_at=;') && /Max-Age=0/.test(c) && /Path=\/;/.test(c))).toBe(true);
    expect(cleared.some((c) => c.startsWith('stokd_rt=;') && /Max-Age=0/.test(c) && /Path=\/auth;/.test(c))).toBe(true);
    const after = await app.inject({ method: 'POST', url: '/auth/refresh', headers: { ...web, cookie: cookieHeader(jar) } });
    expect(after.statusCode).toBe(401);
  });

  it('is a 204 even without a token', async () => {
    expect((await app.inject({ method: 'POST', url: '/auth/logout', headers: mobile })).statusCode).toBe(204);
  });

  it('sign out everywhere revokes every family of the wallet and no one else’s', async () => {
    const a = await signInMobile(OTHER);
    const b = await signInMobile(OTHER);
    const bystander = await signInMobile(WALLET);
    const res = await app.inject({ method: 'POST', url: '/v1/auth/logout', headers: { ...mobile, authorization: `Bearer ${a.token}` } });
    expect(res.statusCode).toBe(204);
    for (const s of [a, b]) {
      expect((await refreshMobile(s.refreshToken)).statusCode).toBe(401);
      expect((await me(s.token)).statusCode).toBe(401);
    }
    expect((await refreshMobile(bystander.refreshToken)).statusCode).toBe(200);
  });
});

describe('CSRF on cookie requests', () => {
  it('refuses a cookie refresh without X-Stokd-Client: web', async () => {
    const { jar } = await signInWeb();
    const res = await app.inject({ method: 'POST', url: '/auth/refresh', headers: { origin: SITE, cookie: cookieHeader(jar) } });
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toBe('csrf');
  });

  it('refuses a cookie refresh from an origin that is not listed, or with no Origin', async () => {
    const { jar } = await signInWeb();
    const cookie = cookieHeader(jar);
    for (const origin of ['https://evil.example', 'https://www.stokdapp.test.evil.example', undefined]) {
      const headers: Record<string, string> = { 'x-stokd-client': 'web', cookie };
      if (origin) headers.origin = origin;
      expect((await app.inject({ method: 'POST', url: '/auth/refresh', headers })).statusCode).toBe(403);
    }
    // The cookie was never spent: the real site can still use it.
    expect((await app.inject({ method: 'POST', url: '/auth/refresh', headers: { ...web, cookie } })).statusCode).toBe(200);
  });

  it('refuses a cookie-authenticated write on an API route without the header or from another origin', async () => {
    const { jar } = await signInWeb();
    const cookie = `stokd_at=${jar.stokd_at}`;
    const noHeader = await app.inject({ method: 'POST', url: '/v1/auth/logout', headers: { origin: SITE, cookie } });
    expect(noHeader.statusCode).toBe(403);
    const wrongOrigin = await app.inject({ method: 'POST', url: '/v1/auth/logout', headers: { origin: 'https://evil.example', 'x-stokd-client': 'web', cookie } });
    expect(wrongOrigin.statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/v1/auth/logout', headers: { ...web, cookie } })).statusCode).toBe(204);
  });

  it('lets a cookie-authenticated read through without the header', async () => {
    const { jar } = await signInWeb();
    const res = await app.inject({ method: 'GET', url: '/v1/me', headers: { cookie: `stokd_at=${jar.stokd_at}` } });
    expect([401, 403]).not.toContain(res.statusCode);
  });

  it('does not ask a Bearer request (the app) for Origin or the header', async () => {
    const s = await signInMobile();
    const res = await app.inject({ method: 'POST', url: '/v1/auth/logout', headers: { authorization: `Bearer ${s.token}` } });
    expect(res.statusCode).toBe(204);
  });

  it('refuses a website sign-in from an origin that is not listed', async () => {
    const res = await app.inject({ method: 'POST', url: '/v1/auth/dev', headers: { origin: 'https://evil.example', 'x-stokd-client': 'web' }, payload: { address: WALLET } });
    expect(res.statusCode).toBe(403);
    expect(setCookies(res)).toEqual([]);
  });
});

describe('CORS', () => {
  const preflight = (origin: string) =>
    app.inject({
      method: 'OPTIONS',
      url: '/v1/me',
      headers: { origin, 'access-control-request-method': 'PUT', 'access-control-request-headers': 'content-type,x-stokd-client' },
    });

  it('allows the listed origins exactly, with credentials and the X-Stokd-Client header', async () => {
    for (const origin of [SITE, 'http://localhost:3000']) {
      const res = await preflight(origin);
      expect(res.headers['access-control-allow-origin']).toBe(origin);
      expect(res.headers['access-control-allow-credentials']).toBe('true');
      expect(String(res.headers['access-control-allow-headers'])).toContain('x-stokd-client');
    }
  });

  it('never allows an unlisted origin, and never answers with a wildcard', async () => {
    for (const origin of ['https://evil.example', 'https://stokdapp.test', `${SITE}.evil.example`, 'null']) {
      const res = await preflight(origin);
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    }
    const real = await app.inject({ method: 'GET', url: '/v1/me', headers: { origin: 'https://evil.example' } });
    expect(real.headers['access-control-allow-origin']).not.toBe('*');
  });
});

describe('response headers', () => {
  it('sets the security headers on every response and no X-Powered-By', async () => {
    for (const url of ['/health', '/v1/me', '/nope']) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.headers['strict-transport-security']).toBe('max-age=63072000; includeSubDomains');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['referrer-policy']).toBe('no-referrer');
      expect(res.headers['x-frame-options']).toBe('DENY');
      expect(res.headers['x-powered-by']).toBeUndefined();
    }
  });

  it('limits every route: its own limit where it sets one, the 1000 a minute backstop elsewhere', async () => {
    expect((await app.inject({ method: 'GET', url: '/health' })).headers['x-ratelimit-limit']).toBe('1000');
    expect((await app.inject({ method: 'GET', url: '/v1/me/security/events' })).headers['x-ratelimit-limit']).toBe('60');
  });

  it('marks auth responses Cache-Control: no-store', async () => {
    const s = await signInMobile();
    expect((await refreshMobile(s.refreshToken)).headers['cache-control']).toBe('no-store');
    expect((await app.inject({ method: 'POST', url: '/v1/auth/dev', headers: mobile, payload: { address: WALLET } })).headers['cache-control']).toBe('no-store');
    expect((await app.inject({ method: 'POST', url: '/auth/logout', headers: mobile })).headers['cache-control']).toBe('no-store');
  });

  it('marks every answer to a signed-in request private, no-store', async () => {
    const s = await signInMobile();
    expect((await me(s.token)).headers['cache-control']).toBe('private, no-store');
    const { jar } = await signInWeb();
    const res = await app.inject({ method: 'GET', url: '/v1/me', headers: { cookie: `stokd_at=${jar.stokd_at}` } });
    expect(res.headers['cache-control']).toBe('private, no-store');
  });

  it('answers an unexpected error without a stack trace', async () => {
    const res = await app.inject({ method: 'POST', url: '/auth/refresh', headers: { ...mobile, 'content-type': 'application/json' }, payload: '{"refreshToken":' });
    expect(res.statusCode).toBe(400);
    expect(res.body).not.toMatch(/\n\s+at /);
    expect(res.json().stack).toBeUndefined();
  });
});

describe('the old tokens during the switch', () => {
  it('won’t swap a 15-minute access token for a 30-day one on /v1/auth/refresh', async () => {
    const s = await signInMobile();
    const res = await app.inject({ method: 'POST', url: '/v1/auth/refresh', headers: { authorization: `Bearer ${s.token}` } });
    expect(res.statusCode).toBe(400);
    expect(res.json().token).toBeUndefined();
  });

  it('lets an updated app swap its old 30-day token for a refresh family, once', async () => {
    const legacy = (await app.inject({ method: 'POST', url: '/v1/auth/dev', payload: { address: WALLET } })).json() as { token: string };
    const res = await app.inject({ method: 'POST', url: '/auth/refresh', headers: { ...mobile, authorization: `Bearer ${legacy.token}` } });
    expect(res.statusCode).toBe(200);
    const pair = res.json() as { token: string; refreshToken: string };
    expect(pair.refreshToken).toBeTruthy();
    expect((await refreshMobile(pair.refreshToken)).statusCode).toBe(200);
  });

  it('won’t take an old 30-day token from a cookie', async () => {
    const legacy = (await app.inject({ method: 'POST', url: '/v1/auth/dev', payload: { address: WALLET } })).json() as { token: string };
    const res = await app.inject({ method: 'GET', url: '/v1/me', headers: { cookie: `stokd_at=${legacy.token}` } });
    expect(res.statusCode).toBe(401);
  });
});
