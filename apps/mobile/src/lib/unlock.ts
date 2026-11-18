/**
 * Face ID (or Touch ID / device passcode) before a remembered session opens the app. Needs the
 * native module from a fresh build; on a build without it, or a device with no biometrics set up,
 * it lets the person straight in rather than locking them out.
 */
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
    const result = await auth.authenticateAsync({ promptMessage: 'Unlock Stokd', cancelLabel: 'Cancel' });
    return result.success;
  } catch (err) {
    console.warn('[unlock] Face ID failed to start:', err);
    return true;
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
