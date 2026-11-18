import { afterEach, describe, expect, it, vi } from 'vitest';

import { codeHash, emailProof, MAX_ATTEMPTS, newCode, readEmailProof, wrongCodeOutcome } from '../../src/routes/emailAuth.js';
import { forAll } from './prop.js';

afterEach(() => {
  vi.useRealTimers();
});

describe('code hashing', () => {
  it('is a 64-char hex HMAC, stable for the same email and code', () => {
    const h = codeHash('a@example.com', '012345');
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(codeHash('a@example.com', '012345')).toBe(h);
  });

  it('never stores the code itself', () => {
    expect(codeHash('a@example.com', '012345')).not.toContain('012345');
  });

  it('binds the code to the email: the same code for another inbox is a different hash', () => {
    expect(codeHash('a@example.com', '012345')).not.toBe(codeHash('b@example.com', '012345'));
    expect(codeHash('a@example.com', '012345')).not.toBe(codeHash('a@example.com', '012346'));
  });

  it('property: no two of many random (email, code) pairs collide', () => {
    const seen = new Map<string, string>();
    forAll(2000, (r) => {
      const pair = `${r.int(0, 50)}@x.com|${String(r.int(0, 999_999)).padStart(6, '0')}`;
      const [email, code] = pair.split('|') as [string, string];
      const h = codeHash(email, code);
      const prev = seen.get(h);
      if (prev) expect(prev).toBe(pair);
      seen.set(h, pair);
    });
  });
});

describe('newCode', () => {
  it('property: always six digits, leading zeros kept', () => {
    for (let i = 0; i < 5000; i++) expect(newCode()).toMatch(/^\d{6}$/);
  });

  it('is spread over the range (not stuck on a few values)', () => {
    const seen = new Set(Array.from({ length: 2000 }, newCode));
    expect(seen.size).toBeGreaterThan(1900);
  });
});

describe('wrong-code outcome (what the conditional attempt bump found)', () => {
  const now = Date.parse('2026-11-18T12:00:00Z');
  const live = new Date(now + 60_000);
  const past = new Date(now - 1);

  it('a bumped, live row: the guess was wrong', () => {
    expect(wrongCodeOutcome({ attempts: 1, expiresAt: live }, true, now)).toBe('wrong_code');
    expect(wrongCodeOutcome({ attempts: MAX_ATTEMPTS, expiresAt: live }, true, now)).toBe('wrong_code');
  });

  it('a bumped row past its expiry: expired', () => {
    expect(wrongCodeOutcome({ attempts: 2, expiresAt: past }, true, now)).toBe('code_expired');
  });

  it('nothing to bump but the row is there: its tries are spent', () => {
    expect(wrongCodeOutcome(undefined, true, now)).toBe('too_many_tries');
  });

  it('nothing to bump and no row: expired, used or never sent (same answer for all, no enumeration)', () => {
    expect(wrongCodeOutcome(undefined, false, now)).toBe('code_expired');
  });

  it('the limit is five tries', () => {
    expect(MAX_ATTEMPTS).toBe(5);
  });
});

describe('email proof', () => {
  it('round-trips the email', () => {
    expect(readEmailProof(emailProof('a@example.com'))).toBe('a@example.com');
  });

  it('expires after 30 minutes', () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse('2026-11-18T12:00:00Z'));
    const proof = emailProof('a@example.com');
    vi.setSystemTime(Date.parse('2026-11-18T12:29:59Z'));
    expect(readEmailProof(proof)).toBe('a@example.com');
    vi.setSystemTime(Date.parse('2026-11-18T12:30:01Z'));
    expect(readEmailProof(proof)).toBeNull();
  });

  it('refuses tampering: another email, a later expiry, a changed MAC, junk', () => {
    const proof = emailProof('a@example.com');
    const [body, mac] = proof.split('.') as [string, string];
    const exp = Buffer.from(body, 'base64url').toString().split('|')[1];
    const forge = (text: string) => `${Buffer.from(text).toString('base64url')}.${mac}`;
    expect(readEmailProof(forge(`b@example.com|${exp}`))).toBeNull();
    expect(readEmailProof(forge(`a@example.com|${Number(exp) + 1e9}`))).toBeNull();
    expect(readEmailProof(`${body}.${mac.slice(0, -1)}${mac.endsWith('A') ? 'B' : 'A'}`)).toBeNull();
    for (const junk of ['', '.', 'abc', `${body}.`, `.${mac}`]) expect(readEmailProof(junk)).toBeNull();
  });
});
