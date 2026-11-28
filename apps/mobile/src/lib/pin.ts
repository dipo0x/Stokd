/**
 * The 4-digit Stokd PIN that opens the app when you come back to it. It belongs to the account: the server keeps
 * it (peppered, never the digits) and counts the wrong tries, so a reinstall, a new phone or a new build doesn't
 * lose it. The phone also keeps a salted SHA-256 in the Keychain, so the lock still opens offline or against an
 * older server that doesn't have the account PIN yet. After MAX_TRIES wrong ones the PIN stops working until
 * Face ID or the phone passcode lets a new one be set.
 */
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

import { ApiError, getPinState, resetPinTriesOnServer, savePin, verifyPin } from './api';

export const PIN_LENGTH = 4;
export const MAX_TRIES = 5;

const HASH_KEY = 'stokd.pin.hash';
const SALT_KEY = 'stokd.pin.salt';
const TRIES_KEY = 'stokd.pin.tries';
const KEYCHAIN = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

const toHex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const digest = (salt: string, pin: string) => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${salt}:${pin}`);

const hasLocalPin = async () => !!(await SecureStore.getItemAsync(HASH_KEY, KEYCHAIN).catch(() => null));

/** This phone's copy of the PIN, so the lock can open without the network. */
async function keepLocal(pin: string) {
  const salt = toHex(Crypto.getRandomBytes(16));
  await SecureStore.setItemAsync(SALT_KEY, salt, KEYCHAIN);
  await SecureStore.setItemAsync(HASH_KEY, await digest(salt, pin), KEYCHAIN);
  await SecureStore.deleteItemAsync(TRIES_KEY, KEYCHAIN).catch(() => {});
}

/** Whether a PIN exists: on this phone, else on the account (a fresh install of an account that has one). */
export async function hasPin(): Promise<boolean> {
  if (await hasLocalPin()) return true;
  return (await getPinState().catch(() => null))?.set ?? false;
}

/** Makes (or changes) the PIN on the account and on this phone. The phone's copy is kept even if the server can't be reached. */
export async function setPin(pin: string) {
  await savePin(pin).catch(() => {});
  await keepLocal(pin);
}

/** Wrong tries so far. */
export async function pinTries(): Promise<number> {
  return Number((await SecureStore.getItemAsync(TRIES_KEY, KEYCHAIN).catch(() => null)) ?? 0) || 0;
}

/** Checks a PIN. `locked` once there have been MAX_TRIES wrong ones in a row. */
export async function checkPin(pin: string): Promise<'ok' | 'wrong' | 'locked'> {
  // The account's PIN is the truth: it also covers a PIN changed from another phone and a reinstall.
  try {
    const r = await verifyPin(pin);
    if (r.ok) {
      await keepLocal(pin);
      return 'ok';
    }
    await SecureStore.setItemAsync(TRIES_KEY, String(MAX_TRIES - r.left), KEYCHAIN);
    return r.left <= 0 ? 'locked' : 'wrong';
  } catch (err) {
    if (err instanceof ApiError && err.status === 423) {
      await SecureStore.setItemAsync(TRIES_KEY, String(MAX_TRIES), KEYCHAIN);
      return 'locked';
    }
    // Offline, or a server without account PINs yet: this phone's copy answers.
  }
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
  await resetPinTriesOnServer().catch(() => {});
}

/** On sign-out: this phone forgets its copy. The account keeps its PIN, so signing back in finds it. */
export async function clearPin() {
  await Promise.all([HASH_KEY, SALT_KEY, TRIES_KEY].map((k) => SecureStore.deleteItemAsync(k, KEYCHAIN).catch(() => {})));
}
