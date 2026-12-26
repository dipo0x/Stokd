import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const findUser = vi.fn();
const sendAccountDeletedEmail = vi.fn(async (_email: string | null) => {});
const drop = vi.fn(async (_key: string) => {});

/** Every query builder call a transaction makes, in order, as [method, ...args]. */
let ops: string[] = [];
let lockedRow: unknown[] = [];

/** A chainable stand-in for a Drizzle builder: records the first method, resolves like a query. */
function builder(first: string, result: () => unknown) {
  const proxy: unknown = new Proxy(() => {}, {
    get(_t, prop) {
      if (prop === 'then') return (ok: (v: unknown) => void, no: (e: unknown) => void) => Promise.resolve(result()).then(ok, no);
      return () => proxy;
    },
  });
  ops.push(first);
  return proxy;
}

vi.mock('../../src/db/client.js', async () => {
  const schema = await vi.importActual<typeof import('../../src/db/schema.js')>('../../src/db/schema.js');
  const tx = {
    select: () => builder('select', () => lockedRow),
    update: () => builder('update', () => []),
    insert: () => builder('insert', () => []),
    delete: () => builder('delete', () => []),
  };
  return {
    schema,
    db: {
      query: { users: { findFirst: findUser } },
      transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
    },
  };
});
vi.mock('../../src/cache.js', () => ({ fresh: (_k: string, _t: number, load: () => Promise<unknown>) => load(), drop }));
vi.mock('../../src/email/deletedMail.js', () => ({ sendAccountDeletedEmail }));

const { checkDeleteToken, DELETE_LINK_TTL_S, deleteToken, eraseWithToken } = await import('../../src/account/erase.js');

const user = { id: '3f2504e0-4f89-41d3-9a0c-0305e82c3301', address: '0x' + 'ab'.repeat(20), email: 'a@example.com', handle: 'alice' };

beforeEach(() => {
  ops = [];
  lockedRow = [{ id: user.id, address: user.address, email: user.email }];
  findUser.mockReset().mockResolvedValue(user);
  sendAccountDeletedEmail.mockClear();
  drop.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
});

const parts = (t: string) => t.split('.') as [string, string, string];

describe('delete link token', () => {
  it('is id.exp.mac with a 24 hour expiry', () => {
    const now = Date.parse('2026-11-18T12:00:00Z');
    const [id, exp] = parts(deleteToken(user, now));
    expect(Buffer.from(id, 'base64url').toString()).toBe(user.id);
    expect(Number(exp)).toBe(now / 1000 + DELETE_LINK_TTL_S);
  });

  it('checks out for the account it was made for', async () => {
    expect(await checkDeleteToken(deleteToken(user))).toEqual({ handle: 'alice' });
  });

  it('expires', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse('2026-11-18T12:00:00Z'));
    const t = deleteToken(user);
    vi.setSystemTime(Date.parse('2026-11-19T11:59:59Z'));
    expect(await checkDeleteToken(t)).not.toBeNull();
    vi.setSystemTime(Date.parse('2026-11-19T12:00:00Z'));
    expect(await checkDeleteToken(t)).toBeNull();
  });

  it('stops working when the wallet or the email on the account changes', async () => {
    const t = deleteToken(user);
    findUser.mockResolvedValue({ ...user, address: '0x' + 'cd'.repeat(20) });
    expect(await checkDeleteToken(t)).toBeNull();
    findUser.mockResolvedValue({ ...user, email: 'new@example.com' });
    expect(await checkDeleteToken(t)).toBeNull();
    findUser.mockResolvedValue({ ...user, email: null });
    expect(await checkDeleteToken(t)).toBeNull();
  });

  it('is single use: once the users row is gone it is invalid', async () => {
    findUser.mockResolvedValue(undefined);
    expect(await checkDeleteToken(deleteToken(user))).toBeNull();
  });

  it('refuses tampering', async () => {
    const t = deleteToken(user);
    const [id, exp, mac] = parts(t);
    // The first character: the last one of a 32-byte MAC carries padding bits, so flipping it can change nothing.
    const flip = (s: string) => (s.startsWith('A') ? 'B' : 'A') + s.slice(1);
    const other = Buffer.from('3f2504e0-4f89-41d3-9a0c-0305e82c3302').toString('base64url');
    for (const bad of [
      `${id}.${Number(exp) + 3600}.${mac}`, // a longer life
      `${id}.${exp}.${flip(mac)}`, // a changed MAC
      `${id}.${exp}`, // missing part
      `${id}.${exp}.${mac}.x`, // extra part
      `${Buffer.from('not-a-uuid').toString('base64url')}.${exp}.${mac}`,
      `${id}.1e12.${mac}`,
      `${id}.${exp}.${mac}${'A'.repeat(300)}`, // too long
      '',
    ]) {
      expect(await checkDeleteToken(bad), bad).toBeNull();
    }
    // Another account's id with this link's MAC: the database returns that other account, whose MAC differs.
    findUser.mockResolvedValue({ ...user, id: '3f2504e0-4f89-41d3-9a0c-0305e82c3302' });
    expect(await checkDeleteToken(`${other}.${exp}.${mac}`)).toBeNull();
  });

  it('does not touch the database for a malformed or expired link', async () => {
    await checkDeleteToken('junk');
    await checkDeleteToken(deleteToken(user, Date.now() - 2 * DELETE_LINK_TTL_S * 1000));
    expect(findUser).not.toHaveBeenCalled();
  });
});

describe('eraseWithToken', () => {
  it('erases in one transaction, revokes sessions first, deletes the users row last', async () => {
    expect(await eraseWithToken(deleteToken(user))).toEqual({ userId: user.id });
    expect(ops[0]).toBe('select'); // the row, locked
    expect(ops.slice(1, 3)).toEqual(['update', 'insert']); // sessions_valid_after, revoked_wallets
    expect(ops.at(-1)).toBe('delete'); // users
    expect(ops.filter((o) => o === 'delete').length).toBe(9); // passkeys, passkey challenges, refresh tokens, security events, agents, limits, oauth codes, email codes, users
  });

  it('drops the cached session cutoff and emails the confirmation to the account’s address', async () => {
    await eraseWithToken(deleteToken(user));
    expect(drop).toHaveBeenCalledWith(`session-cutoff:${user.address}`);
    expect(sendAccountDeletedEmail).toHaveBeenCalledTimes(1);
    expect(sendAccountDeletedEmail).toHaveBeenCalledWith('a@example.com');
  });

  it('passes a null email through (the sender skips it) and skips the email-codes delete', async () => {
    const noEmail = { ...user, email: null };
    lockedRow = [{ id: user.id, address: user.address, email: null }];
    expect(await eraseWithToken(deleteToken(noEmail))).toEqual({ userId: user.id });
    expect(sendAccountDeletedEmail).toHaveBeenCalledWith(null);
    expect(ops.filter((o) => o === 'delete').length).toBe(8);
  });

  it('does nothing for a link whose MAC no longer matches the row (email changed)', async () => {
    lockedRow = [{ id: user.id, address: user.address, email: 'changed@example.com' }];
    expect(await eraseWithToken(deleteToken(user))).toBeNull();
    expect(ops).toEqual(['select']);
    expect(sendAccountDeletedEmail).not.toHaveBeenCalled();
    expect(drop).not.toHaveBeenCalled();
  });

  it('does nothing the second time (row already gone)', async () => {
    lockedRow = [];
    expect(await eraseWithToken(deleteToken(user))).toBeNull();
    expect(sendAccountDeletedEmail).not.toHaveBeenCalled();
  });

  it('never opens a transaction for a malformed link', async () => {
    expect(await eraseWithToken('a.b.c')).toBeNull();
    expect(ops).toEqual([]);
  });
});
