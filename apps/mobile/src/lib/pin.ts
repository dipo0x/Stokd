/**
 * The 4-digit Stokd PIN that opens the app when you come back to it. Kept in the Keychain as a salted SHA-256,
 * never as the digits. Wrong tries are counted in the Keychain too, so closing the app doesn't reset them;
 * after MAX_TRIES the PIN stops working until Face ID or the phone passcode lets a new one be set.
 */
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

export const PIN_LENGTH = 4;
export const MAX_TRIES = 5;

const HASH_KEY = 'stokd.pin.hash';
const SALT_KEY = 'stokd.pin.salt';
const TRIES_KEY = 'stokd.pin.tries';
const KEYCHAIN = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

const toHex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const digest = (salt: string, pin: string) => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${salt}:${pin}`);

export async function hasPin(): Promise<boolean> {
  return !!(await SecureStore.getItemAsync(HASH_KEY, KEYCHAIN).catch(() => null));
}

export async function setPin(pin: string) {
  const salt = toHex(Crypto.getRandomBytes(16));
  await SecureStore.setItemAsync(SALT_KEY, salt, KEYCHAIN);
  await SecureStore.setItemAsync(HASH_KEY, await digest(salt, pin), KEYCHAIN);
  await SecureStore.deleteItemAsync(TRIES_KEY, KEYCHAIN).catch(() => {});
}

/** Wrong tries so far. */
export async function pinTries(): Promise<number> {
  return Number((await SecureStore.getItemAsync(TRIES_KEY, KEYCHAIN).catch(() => null)) ?? 0) || 0;
}

/** Checks a PIN. `locked` once there have been MAX_TRIES wrong ones in a row. */
export async function checkPin(pin: string): Promise<'ok' | 'wrong' | 'locked'> {
  const tries = await pinTries();
  if (tries >= MAX_TRIES) return 'locked';
  const [salt, hash] = await Promise.all([SecureStore.getItemAsync(SALT_KEY, KEYCHAIN), SecureStore.getItemAsync(HASH_KEY, KEYCHAIN)]);
  if (!salt || !hash) return 'wrong';
  if ((await digest(salt, pin)) === hash) {
    await SecureStore.deleteItemAsync(TRIES_KEY, KEYCHAIN).catch(() => {});
    return 'ok';
  }
  await SecureStore.setItemAsync(TRIES_KEY, String(tries + 1), KEYCHAIN);
  return tries + 1 >= MAX_TRIES ? 'locked' : 'wrong';
}

/** Face ID or the passcode just proved it's the owner: wrong tries start over. */
export async function resetPinTries() {
  await SecureStore.deleteItemAsync(TRIES_KEY, KEYCHAIN).catch(() => {});
}

/** On sign-out: the PIN belonged to that account. */
export async function clearPin() {
  await Promise.all([HASH_KEY, SALT_KEY, TRIES_KEY].map((k) => SecureStore.deleteItemAsync(k, KEYCHAIN).catch(() => {})));
}
