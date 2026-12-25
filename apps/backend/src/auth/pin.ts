/**
 * The account's 4-digit PIN. Four digits have only 10,000 possibilities, so the hash alone could never keep
 * them safe from someone holding the database: what protects the PIN is that it is peppered with a server
 * secret (the PIN key, auth/keys.ts: PIN_PEPPER, never in the database) and that the server stops answering
 * after MAX_TRIES wrong ones.
 *
 * Stored as "v2:<key id>:<salt>:<hash>", the key id naming which pepper made it. Hashes from before the key
 * split are "<salt>:<hash>", peppered with JWT_SECRET itself; they still check out, and routes/users.ts hashes
 * the PIN again with the current pepper the next time it is entered right (pinNeedsRehash).
 */
import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

import { derivedKey, keyFor, keyId, sharedLegacyKey } from './keys.js';

export const PIN_LENGTH = 4;
export const MAX_PIN_TRIES = 5;

const scryptAsync = (secret: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) => scrypt(secret, salt, 32, (err, key) => (err ? reject(err) : resolve(key))));

const peppered = (pin: string, pepper: Buffer) => createHmac('sha256', pepper).update(`stokd-pin:${pin}`).digest('hex');

/** The pepper a stored hash was made with, if this server still has it. */
function pepperOf(stored: string): { pepper: Buffer; salt: string; hash: string } | null {
  const parts = stored.split(':');
  if (parts.length === 2) {
    const [salt, hash] = parts as [string, string];
    return { pepper: sharedLegacyKey(), salt, hash };
  }
  if (parts.length !== 4 || parts[0] !== 'v2') return null;
  const [, id, salt, hash] = parts as [string, string, string, string];
  // The current key, or the one derived from JWT_SECRET (hashes made before PIN_PEPPER was set).
  const pepper = [keyFor('pin'), derivedKey('pin')].find((k) => keyId(k) === id);
  return pepper ? { pepper, salt, hash } : null;
}

/** "v2:<key id>:<salt>:<hash>", salt and hash in hex. */
export async function hashPin(pin: string): Promise<string> {
  const pepper = keyFor('pin');
  const salt = randomBytes(16);
  return `v2:${keyId(pepper)}:${salt.toString('hex')}:${(await scryptAsync(peppered(pin, pepper), salt)).toString('hex')}`;
}

export async function pinMatches(pin: string, stored: string): Promise<boolean> {
  const found = pepperOf(stored);
  if (!found || !found.salt || !found.hash) return false;
  const want = Buffer.from(found.hash, 'hex');
  const got = await scryptAsync(peppered(pin, found.pepper), Buffer.from(found.salt, 'hex'));
  return want.length === got.length && timingSafeEqual(want, got);
}

/** Whether a hash that just matched was made with an older pepper, and should be made again with the current one. */
export function pinNeedsRehash(stored: string): boolean {
  const parts = stored.split(':');
  return !(parts.length === 4 && parts[0] === 'v2' && parts[1] === keyId(keyFor('pin')));
}
