/**
 * Face ID (or Touch ID / device passcode) before a remembered session opens the app. Needs the
 * native module from a fresh build; on a build without it, or a device with no biometrics set up,
 * it lets the person straight in rather than locking them out.
 */
import { t } from './i18n';

type LocalAuth = typeof import('expo-local-authentication');

let localAuth: LocalAuth | null | undefined;

function load(): LocalAuth | null {
  if (localAuth !== undefined) return localAuth;
  try {
    localAuth = require('expo-local-authentication') as LocalAuth;
  } catch {
    console.warn('[unlock] expo-local-authentication is not in this build; rebuild to turn on Face ID');
    localAuth = null;
  }
  return localAuth;
}

/** True when the person may continue. */
export async function unlockWithBiometrics(): Promise<boolean> {
  const auth = load();
  if (!auth) return true;
  try {
    const [hasHardware, enrolled] = await Promise.all([auth.hasHardwareAsync(), auth.isEnrolledAsync()]);
    if (!hasHardware || !enrolled) return true;
    const result = await auth.authenticateAsync({ promptMessage: t('errors.unlockPrompt'), cancelLabel: t('common.cancel') });
    return result.success;
  } catch (err) {
    console.warn('[unlock] Face ID failed to start:', err);
    return true;
  }
}

/**
 * Strict check for secrets like the recovery phrase: Face ID, or the phone passcode as the fallback. Unlike
 * `unlockWithBiometrics` it never waves someone through because Face ID is missing or fails to start. The one
 * exception is a phone with no passcode at all, where there is nothing to check against.
 */
export async function confirmOwner(reason: string): Promise<boolean> {
  const auth = load();
  if (!auth) return false;
  try {
    const level = await auth.getEnrolledLevelAsync();
    if (level === auth.SecurityLevel.NONE) return true;
    const result = await auth.authenticateAsync({ promptMessage: reason, cancelLabel: t('common.cancel'), disableDeviceFallback: false });
    return result.success;
  } catch (err) {
    console.warn('[unlock] owner check failed:', err);
    return false;
  }
}

/**
 * Face ID alone, for the lock screen: no phone-passcode fallback, because the Stokd PIN is the fallback there.
 * `unavailable` when this phone has no Face ID / Touch ID set up (or the build lacks the module).
 */
export async function biometricOnly(reason: string): Promise<'ok' | 'failed' | 'unavailable'> {
  const auth = load();
  if (!auth) return 'unavailable';
  try {
    const [hasHardware, enrolled] = await Promise.all([auth.hasHardwareAsync(), auth.isEnrolledAsync()]);
    if (!hasHardware || !enrolled) return 'unavailable';
    const result = await auth.authenticateAsync({ promptMessage: reason, cancelLabel: t('common.cancel'), disableDeviceFallback: true, fallbackLabel: '' });
    return result.success ? 'ok' : 'failed';
  } catch {
    return 'failed';
  }
}

const PASSKEY_KEY = 'stokd.passkey.enabled';

/** Whether the person chose to use Face ID ("passkey") to come back. On unless they said no. */
export async function passkeyEnabled(): Promise<boolean> {
  try {
    const SecureStore = require('expo-secure-store') as typeof import('expo-secure-store');
    return (await SecureStore.getItemAsync(PASSKEY_KEY)) !== 'off';
  } catch {
    return true;
  }
}

export async function setPasskeyEnabled(on: boolean) {
  try {
    const SecureStore = require('expo-secure-store') as typeof import('expo-secure-store');
    await SecureStore.setItemAsync(PASSKEY_KEY, on ? 'on' : 'off');
  } catch {
    /* the default (on) applies */
  }
}

const OFFERED_KEY = 'stokd.passkey.offered';

/** Whether "turn on passkey?" was already put to the person on this phone. It is asked once, never on every sign-in. */
export async function passkeyOffered(): Promise<boolean> {
  try {
    const SecureStore = require('expo-secure-store') as typeof import('expo-secure-store');
    return (await SecureStore.getItemAsync(OFFERED_KEY)) === 'yes';
  } catch {
    return true;
  }
}

export async function markPasskeyOffered() {
  try {
    const SecureStore = require('expo-secure-store') as typeof import('expo-secure-store');
    await SecureStore.setItemAsync(OFFERED_KEY, 'yes');
  } catch {
    /* it may be asked again next time */
  }
}
