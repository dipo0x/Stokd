/**
 * One key per job. JWT_SECRET used to sign sessions, sign agent tokens, pepper PINs and MAC every emailed link,
 * so a leak of it broke all of them at once, and rotating it would have stopped every PIN. Now JWT_SECRET only
 * signs sessions (auth/session.ts), and every other job asks here for its own key:
 *  - its own variable when one is set (PIN_PEPPER, AGENT_TOKEN_SECRET), so it is independent of JWT_SECRET;
 *  - otherwise a key derived from JWT_SECRET with HKDF under the job's name, so a key for one job never checks
 *    out for another, even though both still change if JWT_SECRET does.
 */
import { createHash, hkdfSync } from 'node:crypto';

import { env } from '../env.js';

export type Purpose = 'pin' | 'agent-token' | 'email-code' | 'email-proof' | 'unsubscribe' | 'account-delete';

const OWN: Partial<Record<Purpose, () => string | undefined>> = {
  pin: () => env.PIN_PEPPER,
  'agent-token': () => env.AGENT_TOKEN_SECRET,
};

/** The key JWT_SECRET gives `purpose` when it has no variable of its own. */
export function derivedKey(purpose: Purpose): Buffer {
  return Buffer.from(hkdfSync('sha256', env.JWT_SECRET, 'stokd', `stokd:${purpose}:v1`, 32));
}

const cache = new Map<Purpose, Buffer>();

/** The key for `purpose`: its own variable, else derived from JWT_SECRET. */
export function keyFor(purpose: Purpose): Buffer {
  let key = cache.get(purpose);
  if (!key) {
    const own = OWN[purpose]?.();
    key = own ? Buffer.from(own) : derivedKey(purpose);
    cache.set(purpose, key);
  }
  return key;
}

/** JWT_SECRET itself, as every job used it before the split. Only for reading what was made with it then. */
export const sharedLegacyKey = () => Buffer.from(env.JWT_SECRET);

/** A short public tag naming a key, stored next to what it made so the right key can be found later. */
export const keyId = (key: Buffer) => createHash('sha256').update('stokd:key-id:').update(key).digest('hex').slice(0, 8);
