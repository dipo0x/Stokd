import { decodeJwt, SignJWT } from 'jose';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const users = { findFirst: vi.fn() };
const revokedWallets = { findFirst: vi.fn() };
const updateReturning = vi.fn();
const drop = vi.fn(async () => {});

vi.mock('../../src/db/client.js', async () => {
  const schema = await vi.importActual<typeof import('../../src/db/schema.js')>('../../src/db/schema.js');
  return {
    schema,
    db: {
      query: { users, revokedWallets },
      update: () => ({ set: () => ({ where: () => ({ returning: updateReturning }) }) }),
    },
  };
});
// No cache in unit tests: every cutoff read goes to the (mocked) database.
vi.mock('../../src/cache.js', () => ({ fresh: (_k: string, _t: number, load: () => Promise<unknown>) => load(), drop }));

const { issueSession, requireAuth, revokeSessions, revokedSince } = await import('../../src/auth/session.js');

const SECRET = new TextEncoder().encode(process.env.JWT_SECRET);
const WALLET = '0x' + 'ab'.repeat(20);

type Sent = { code?: number; body?: { error: string } };
function call(token?: string) {
  const sent: Sent = {};
  const reply = {
    code(c: number) {
      sent.code = c;
      return reply;
    },
    send(b: { error: string }) {
      sent.body = b;
      return reply;
    },
  };
  const req = { headers: token === undefined ? {} : { authorization: `Bearer ${token}` } } as unknown as Parameters<typeof requireAuth>[0];
  return { req, reply: reply as unknown as Parameters<typeof requireAuth>[1], sent };
}

async function auth(token?: string) {
  const c = call(token);
  await requireAuth(c.req, c.reply);
  return { ...c.sent, address: (c.req as { address?: string }).address };
}

const sign = (claims: Record<string, unknown>, opts: { sub?: string; iss?: string; iat?: number; exp?: number | string; secret?: Uint8Array } = {}) => {
  let j = new SignJWT(claims).setProtectedHeader({ alg: 'HS256' }).setSubject(opts.sub ?? WALLET).setIssuer(opts.iss ?? 'stokd');
  j = opts.iat === undefined ? j.setIssuedAt() : j.setIssuedAt(opts.iat);
  j = j.setExpirationTime(opts.exp ?? '1h');
  return j.sign(opts.secret ?? SECRET);
};

beforeEach(() => {
  users.findFirst.mockReset().mockResolvedValue(undefined);
  revokedWallets.findFirst.mockReset().mockResolvedValue(undefined);
  updateReturning.mockReset();
  drop.mockClear();
});

describe('issueSession', () => {
  it('signs a lowercased wallet, issuer stokd, 30 days', async () => {
    const t = await issueSession(WALLET.toUpperCase().replace('0X', '0x') as `0x${string}`);
    const c = decodeJwt(t);
    expect(c.sub).toBe(WALLET);
    expect(c.iss).toBe('stokd');
    expect(c.exp! - c.iat!).toBe(30 * 24 * 3600);
    expect(Object.keys(c).sort()).toEqual(['exp', 'iat', 'iss', 'sub']);
  });

  it('is accepted by requireAuth', async () => {
    const r = await auth(await issueSession(WALLET as `0x${string}`));
    expect(r.code).toBeUndefined();
    expect(r.address).toBe(WALLET);
  });
});

describe('requireAuth: token claims', () => {
  it('needs a Bearer header', async () => {
    expect((await auth()).code).toBe(401);
    const c = call();
    (c.req.headers as Record<string, string>).authorization = `Basic ${await sign({})}`;
    await requireAuth(c.req, c.reply);
    expect(c.sent.code).toBe(401);
  });

  it('refuses expired tokens', async () => {
    const now = Math.floor(Date.now() / 1000);
    expect((await auth(await sign({}, { iat: now - 7200, exp: now - 1 }))).code).toBe(401);
  });

  it('refuses another issuer, another secret, or a token that is not a JWT', async () => {
    expect((await auth(await sign({}, { iss: 'https://api.test.stokdapp.xyz' }))).code).toBe(401);
    expect((await auth(await sign({}, { secret: new TextEncoder().encode('x'.repeat(48)) }))).code).toBe(401);
    expect((await auth('not.a.jwt')).code).toBe(401);
  });

  it('refuses an unsigned (alg none) token', async () => {
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const none = `${b64({ alg: 'none' })}.${b64({ sub: WALLET, iss: 'stokd', iat: now, exp: now + 60 })}.`;
    expect((await auth(none)).code).toBe(401);
  });

  it('refuses an agent token (it carries a cid), even under the session issuer', async () => {
    expect((await auth(await sign({ cid: 'c0ffee' }))).code).toBe(401);
  });

  it('refuses a subject that is not a lowercase address', async () => {
    for (const sub of ['0x' + 'AB'.repeat(20), '0x1234', 'alice', '0x' + 'ab'.repeat(20) + '00']) {
      expect((await auth(await sign({}, { sub }))).code, sub).toBe(401);
    }
  });

  it('requires iat and exp', async () => {
    const noIat = await new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(WALLET).setIssuer('stokd').setExpirationTime('1h').sign(SECRET);
    expect((await auth(noIat)).code).toBe(401);
    const noExp = await new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(WALLET).setIssuer('stokd').setIssuedAt().sign(SECRET);
    expect((await auth(noExp)).code).toBe(401);
  });
});

describe('requireAuth: sign-out cutoff', () => {
  const iat = Math.floor(Date.now() / 1000) - 600;
  const token = () => sign({}, { iat });

  it('passes with no cutoff anywhere', async () => {
    expect((await auth(await token())).code).toBeUndefined();
  });

  it('refuses a token issued before sessions_valid_after', async () => {
    users.findFirst.mockResolvedValue({ sessionsValidAfter: new Date((iat + 60) * 1000) });
    const r = await auth(await token());
    expect(r.code).toBe(401);
    expect(r.body?.error).toBe('session_revoked');
  });

  it('passes a token issued after the cutoff', async () => {
    users.findFirst.mockResolvedValue({ sessionsValidAfter: new Date((iat - 60) * 1000) });
    expect((await auth(await token())).code).toBeUndefined();
  });

  it('treats the same second as before the cutoff (iat is whole seconds)', async () => {
    users.findFirst.mockResolvedValue({ sessionsValidAfter: new Date(iat * 1000 + 500) });
    expect((await auth(await token())).body?.error).toBe('session_revoked');
    users.findFirst.mockResolvedValue({ sessionsValidAfter: new Date(iat * 1000) });
    expect((await auth(await token())).code).toBeUndefined();
  });

  it('honours revoked_wallets when the users row is gone (erased account)', async () => {
    revokedWallets.findFirst.mockResolvedValue({ revokedAt: new Date((iat + 1) * 1000) });
    expect((await auth(await token())).body?.error).toBe('session_revoked');
  });

  it('uses the later of the two cutoffs', async () => {
    users.findFirst.mockResolvedValue({ sessionsValidAfter: new Date((iat - 3600) * 1000) });
    revokedWallets.findFirst.mockResolvedValue({ revokedAt: new Date((iat + 5) * 1000) });
    expect((await auth(await token())).body?.error).toBe('session_revoked');
    users.findFirst.mockResolvedValue({ sessionsValidAfter: new Date((iat + 5) * 1000) });
    revokedWallets.findFirst.mockResolvedValue({ revokedAt: new Date((iat - 3600) * 1000) });
    expect((await auth(await token())).body?.error).toBe('session_revoked');
  });

  it('fails closed: a database error is thrown, not read as valid or signed out', async () => {
    users.findFirst.mockRejectedValue(new Error('db down'));
    const c = call(await token());
    await expect(requireAuth(c.req, c.reply)).rejects.toThrow('db down');
    expect((c.req as { address?: string }).address).toBeUndefined();
  });

  it('looks the cutoff up by the token subject', async () => {
    await auth(await token());
    expect(users.findFirst).toHaveBeenCalledTimes(1);
    expect(revokedWallets.findFirst).toHaveBeenCalledTimes(1);
  });
});

describe('revokeSessions', () => {
  it('stores a cutoff and drops the cached one', async () => {
    updateReturning.mockResolvedValue([{ id: 'u1' }]);
    expect(await revokeSessions(WALLET.toUpperCase().replace('0X', '0x'))).toBe(true);
    expect(drop).toHaveBeenCalledWith(`session-cutoff:${WALLET}`);
  });

  it('says so when there is no users row to hold the cutoff', async () => {
    updateReturning.mockResolvedValue([]);
    expect(await revokeSessions(WALLET)).toBe(false);
    expect(drop).toHaveBeenCalled();
  });
});

describe('revokedSince (the uncached check a refresh makes)', () => {
  beforeEach(() => {
    users.findFirst.mockReset();
    revokedWallets.findFirst.mockReset();
  });

  it('is false when the wallet has no cutoff', async () => {
    users.findFirst.mockResolvedValue(undefined);
    revokedWallets.findFirst.mockResolvedValue(undefined);
    expect(await revokedSince(WALLET, Math.floor(Date.now() / 1000))).toBe(false);
  });

  it('is true for a token issued before a sign-out, false for one issued after', async () => {
    const cutoff = new Date('2026-11-18T12:00:00Z');
    users.findFirst.mockResolvedValue({ sessionsValidAfter: cutoff });
    revokedWallets.findFirst.mockResolvedValue(undefined);
    expect(await revokedSince(WALLET, cutoff.getTime() / 1000 - 60)).toBe(true);
    expect(await revokedSince(WALLET, cutoff.getTime() / 1000 + 60)).toBe(false);
  });

  it('counts an erased account as revoked', async () => {
    const erased = new Date('2026-11-18T12:00:00Z');
    users.findFirst.mockResolvedValue(undefined);
    revokedWallets.findFirst.mockResolvedValue({ revokedAt: erased });
    expect(await revokedSince(WALLET.toUpperCase().replace('0X', '0x'), erased.getTime() / 1000 - 1)).toBe(true);
  });
});
