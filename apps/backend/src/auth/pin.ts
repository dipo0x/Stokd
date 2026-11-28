/**
 * The account's 4-digit PIN. Four digits have only 10,000 possibilities, so the hash alone could never keep
 * them safe from someone holding the database: what protects the PIN is that it is peppered with a server
 * secret (JWT_SECRET, never in the database) and that the server stops answering after MAX_TRIES wrong ones.
 */
import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

import { env } from '../env.js';

export const PIN_LENGTH = 4;
export const MAX_PIN_TRIES = 5;

const scryptAsync = (secret: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) => scrypt(secret, salt, 32, (err, key) => (err ? reject(err) : resolve(key))));

const peppered = (pin: string) => createHmac('sha256', env.JWT_SECRET).update(`stokd-pin:${pin}`).digest('hex');

/** "salt:hash", both hex. */
export async function hashPin(pin: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await scryptAsync(peppered(pin), salt)).toString('hex')}`;
}

export async function pinMatches(pin: string, stored: string): Promise<boolean> {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const want = Buffer.from(hash, 'hex');
  const got = await scryptAsync(peppered(pin), Buffer.from(salt, 'hex'));
  return want.length === got.length && timingSafeEqual(want, got);
}
