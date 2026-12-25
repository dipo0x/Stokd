/**
 * One key per job (auth/keys.ts), and what was made with the old shared JWT_SECRET still reading where it must:
 * PINs hashed before the split, PINs hashed before PIN_PEPPER was set, and unsubscribe links already sent.
 */
import { createHmac, scryptSync } from 'node:crypto';

import { jwtVerify, SignJWT } from 'jose';
import { afterAll, describe, expect, it, vi } from 'vitest';

// Set before env.ts is read: this file runs with its own PIN_PEPPER, as production should.
vi.stubEnv('PIN_PEPPER', 'pin-pepper-pin-pepper-pin-pepper-0123456789');
afterAll(() => vi.unstubAllEnvs());

const { derivedKey, keyFor, keyId, sharedLegacyKey } = await import('../../src/auth/keys.js');
const { hashPin, pinMatches, pinNeedsRehash } = await import('../../src/auth/pin.js');
const { readUnsubscribeToken, unsubscribeToken } = await import('../../src/email/send.js');

const PURPOSES = ['pin', 'agent-token', 'email-code', 'email-proof', 'unsubscribe', 'account-delete'] as const;

/** A PIN hash the way it was made before the split: "<salt>:<hash>", peppered with JWT_SECRET. */
function legacyHash(pin: string) {
  const salt = Buffer.alloc(16, 7);
  const peppered = createHmac('sha256', process.env.JWT_SECRET!).update(`stokd-pin:${pin}`).digest('hex');
  return `${salt.toString('hex')}:${scryptSync(peppered, salt, 32).toString('hex')}`;
}

/** A v2 hash made with `pepper`, as hashPin would have with that key. */
function v2Hash(pin: string, pepper: Buffer) {
  const salt = Buffer.alloc(16, 9);
  const peppered = createHmac('sha256', pepper).update(`stokd-pin:${pin}`).digest('hex');
  return `v2:${keyId(pepper)}:${salt.toString('hex')}:${scryptSync(peppered, salt, 32).toString('hex')}`;
}

describe('keys', () => {
  it('gives every job a different key, none of them JWT_SECRET', () => {
    const keys = PURPOSES.map((p) => keyFor(p).toString('hex'));
    expect(new Set(keys).size).toBe(PURPOSES.length);
    expect(keys).not.toContain(sharedLegacyKey().toString('hex'));
  });

  it('uses PIN_PEPPER itself when it is set', () => {
    expect(keyFor('pin').toString()).toBe(process.env.PIN_PEPPER);
    expect(keyFor('pin').equals(derivedKey('pin'))).toBe(false);
  });

  it('a token signed with JWT_SECRET does not verify as an agent token, and the other way round', async () => {
    const forged = await new SignJWT({ cid: 'c' }).setProtectedHeader({ alg: 'HS256' }).setSubject('0xabc').sign(sharedLegacyKey());
    await expect(jwtVerify(forged, keyFor('agent-token'))).rejects.toThrow();
    const agent = await new SignJWT({ cid: 'c' }).setProtectedHeader({ alg: 'HS256' }).setSubject('0xabc').sign(keyFor('agent-token'));
    await expect(jwtVerify(agent, sharedLegacyKey())).rejects.toThrow();
  });
});

describe('PIN hashes across the split', () => {
  it('new hashes use the PIN key and need nothing more', async () => {
    const h = await hashPin('4821');
    expect(h.startsWith(`v2:${keyId(keyFor('pin'))}:`)).toBe(true);
    expect(await pinMatches('4821', h)).toBe(true);
    expect(await pinMatches('4822', h)).toBe(false);
    expect(pinNeedsRehash(h)).toBe(false);
  });

  it('a hash from before the split still checks out, and is due for a new one', async () => {
    const h = legacyHash('4821');
    expect(await pinMatches('4821', h)).toBe(true);
    expect(await pinMatches('0000', h)).toBe(false);
    expect(pinNeedsRehash(h)).toBe(true);
  });

  it('a hash made before PIN_PEPPER was set (derived key) still checks out, and is due for a new one', async () => {
    const h = v2Hash('4821', derivedKey('pin'));
    expect(await pinMatches('4821', h)).toBe(true);
    expect(pinNeedsRehash(h)).toBe(true);
  });

  it('a hash from a pepper this server does not have never matches', async () => {
    expect(await pinMatches('4821', v2Hash('4821', Buffer.from('some-other-pepper-some-other-pepper-00')))).toBe(false);
    expect(await pinMatches('4821', 'garbage')).toBe(false);
  });
});

describe('unsubscribe links across the split', () => {
  const user = '3f2504e0-4f89-11d3-9a0c-0305e82c3301';
  it('reads new links and links already sent, signed with JWT_SECRET', () => {
    expect(readUnsubscribeToken(unsubscribeToken(user))).toBe(user);
    const old = `${Buffer.from(user).toString('base64url')}.${createHmac('sha256', process.env.JWT_SECRET!).update(`unsub:${user}`).digest('base64url')}`;
    expect(readUnsubscribeToken(old)).toBe(user);
  });
  it('refuses a link for another user, or signed with another key', () => {
    const [, mac] = unsubscribeToken(user).split('.');
    expect(readUnsubscribeToken(`${Buffer.from('someone-else').toString('base64url')}.${mac}`)).toBeNull();
    const other = createHmac('sha256', 'not-our-key').update(`unsub:${user}`).digest('base64url');
    expect(readUnsubscribeToken(`${Buffer.from(user).toString('base64url')}.${other}`)).toBeNull();
  });
});
