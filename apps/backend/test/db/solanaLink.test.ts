/**
 * Linking a Solana address (PUT /v1/me/solana) against the real migrations, with real ed25519 keys. A session
 * alone links the first address; moving deliveries to another one also needs the linked key, and the person is
 * told when it happens.
 */
import type { PGlite } from '@electric-sql/pglite';
import { ed25519 } from '@noble/curves/ed25519';
import { base58 } from '@scure/base';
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
const pushes = vi.hoisted(() => [] as { key: string; userIds: string[] }[]);
vi.mock('../../src/push/expo.js', async (importActual) => ({
  ...(await importActual<typeof import('../../src/push/expo.js')>()),
  notifyUsers: async (key: string, userIds: string[]) => {
    pushes.push({ key, userIds });
  },
}));

const WALLET = '0x' + 'c4'.repeat(20);
const key = () => {
  const secret = ed25519.utils.randomSecretKey();
  return { secret, address: base58.encode(ed25519.getPublicKey(secret)) };
};
const sign = (secret: Uint8Array, message: string) => base58.encode(ed25519.sign(new TextEncoder().encode(message), secret));
const first = key();
const second = key();

let app: FastifyInstance;
let auth: Record<string, string>;
let link: (solana: string, wallet: string) => string;
let relink: (from: string, to: string, wallet: string) => string;

beforeAll(async () => {
  pg = await migratedDb();
  const { drizzle } = await import('drizzle-orm/pglite');
  const schema = await import('../../src/db/schema.js');
  holder.db = drizzle(pg, { schema, casing: 'snake_case' });
  ({ linkMessage: link, relinkMessage: relink } = await import('../../src/routes/xstocks.js'));
  const { buildServer } = await import('../../src/server.js');
  app = await buildServer();
  await app.ready();
  await pg.query(`insert into users (address, handle) values ($1, 'linker')`, [WALLET]);
  const s = (await app.inject({ method: 'POST', url: '/v1/auth/dev', headers: { 'x-stokd-client': 'mobile' }, payload: { address: WALLET } })).json();
  auth = { 'x-stokd-client': 'mobile', authorization: `Bearer ${s.token}` };
});

afterAll(async () => {
  await app?.close();
  await pg?.close();
});

const put = (payload: Record<string, string>) => app.inject({ method: 'PUT', url: '/v1/me/solana', headers: auth, payload });
/** Pushes with this key prefix, once the alert sent after the response has gone (security/alerts.ts). */
const pushed = async (prefix: string, n: number) => {
  await vi.waitFor(() => expect(pushes.filter((p) => p.key.startsWith(prefix))).toHaveLength(n));
  return pushes.filter((p) => p.key.startsWith(prefix));
};
const events = async (kind: string) =>
  (await pg.query<{ detail: string }>(`select detail from security_events where address = $1 and kind = $2`, [WALLET, kind])).rows;
const linked = async () => (await pg.query<{ solana_address: string | null }>(`select solana_address from users where address = $1`, [WALLET])).rows[0]!.solana_address;

describe('linking a Solana address', () => {
  it('refuses a signature from another key', async () => {
    expect((await put({ address: first.address, signature: sign(second.secret, link(first.address, WALLET)) })).statusCode).toBe(401);
    expect(await linked()).toBeNull();
  });

  it('links the first address with its own signature, logs it and tells the person', async () => {
    const res = await put({ address: first.address, signature: sign(first.secret, link(first.address, WALLET)) });
    expect(res.statusCode).toBe(200);
    expect(await linked()).toBe(first.address);
    expect(await events('solana_linked')).toEqual([{ detail: first.address }]);
    const [push] = await pushed('security:solana_linked:', 1);
    expect(push!.key).toBe(`security:solana_linked:${push!.userIds[0]}:${first.address}`);
  });

  it('links the same address again as a no-op', async () => {
    expect((await put({ address: first.address, signature: sign(first.secret, link(first.address, WALLET)) })).statusCode).toBe(200);
    expect(await linked()).toBe(first.address);
  });

  it('refuses a switch to another address signed only by the new key', async () => {
    const res = await put({ address: second.address, signature: sign(second.secret, link(second.address, WALLET)) });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('solana_linked');
    expect(await linked()).toBe(first.address);
  });

  it('refuses a switch whose consent is not from the linked key', async () => {
    const res = await put({
      address: second.address,
      signature: sign(second.secret, link(second.address, WALLET)),
      previousSignature: sign(second.secret, relink(first.address, second.address, WALLET)),
    });
    expect(res.statusCode).toBe(401);
    expect(await linked()).toBe(first.address);
  });

  it('switches with both signatures, and tells the person', async () => {
    const res = await put({
      address: second.address,
      signature: sign(second.secret, link(second.address, WALLET)),
      previousSignature: sign(first.secret, relink(first.address, second.address, WALLET)),
    });
    expect(res.statusCode).toBe(200);
    expect(await linked()).toBe(second.address);
    expect(await events('solana_changed')).toEqual([{ detail: second.address }]);
    const [push] = await pushed('security:solana_changed:', 1);
    expect(push!.key).toBe(`security:solana_changed:${push!.userIds[0]}:${second.address}`);
  });
});
