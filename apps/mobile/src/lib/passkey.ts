/**
 * Real passkeys (WebAuthn), kept in iCloud Keychain and opened with Face ID by the system sheet.
 *
 * They belong to www.stokdapp.xyz: that site serves /.well-known/apple-app-site-association naming
 * YCKKUWB4WD.xyz.stokd.app, and app.json gives the app the matching `webcredentials:` associated domain.
 * Both have to be in place or iOS refuses to show the passkey sheet.
 *
 * Needs the native module from a fresh build (`npx expo run:ios`). On a build without it, `passkeysSupported`
 * is false and the app falls back to Face ID over the wallet on this phone.
 */
import type { PasskeyCreateRequest, PasskeyGetRequest } from 'react-native-passkey';

import { passkeyLoginOptions, passkeyRegisterOptions, verifyPasskeyLogin, verifyPasskeyRegistration, type Session } from './api';

type PasskeyModule = typeof import('react-native-passkey');

let mod: PasskeyModule | null | undefined;

function load(): PasskeyModule | null {
  if (mod !== undefined) return mod;
  try {
    mod = require('react-native-passkey') as PasskeyModule;
  } catch {
    console.warn('[passkey] react-native-passkey is not in this build; rebuild to turn on passkeys');
    mod = null;
  }
  return mod;
}

/** True when this build and this phone can make and use passkeys. */
export function passkeysSupported(): boolean {
  try {
    return load()?.Passkey.isSupported() ?? false;
  } catch {
    return false;
  }
}

/** The library rejects with `{ error, message }`; `error` names what happened. */
const errorCode = (err: unknown) => (err as { error?: string })?.error;

/** The person closed the passkey sheet. */
export const isPasskeyCancel = (err: unknown) => errorCode(err) === 'UserCancelled';

/** This phone has no Stokd passkey (or the server no longer knows the one it picked). */
export const isNoPasskey = (err: unknown) =>
  errorCode(err) === 'NoCredentials' || (err as { code?: string })?.code === 'unknown_passkey';

/** The associated domain or the AASA file is wrong: the build or the site needs fixing, not the person. */
export const isPasskeyMisconfigured = (err: unknown) => errorCode(err) === 'BadConfiguration';

/**
 * Makes a passkey for the signed-in account: the system sheet asks for Face ID and saves it to
 * iCloud Keychain, then the server keeps its public key. Throws on cancel or failure.
 */
export async function createPasskey(): Promise<void> {
  const lib = load();
  if (!lib) throw new Error('Passkeys need a newer build of Stokd.');
  const options = await passkeyRegisterOptions();
  const result = await lib.Passkey.createPlatformKey(options as unknown as PasskeyCreateRequest);
  await verifyPasskeyRegistration(result);
}

/**
 * Signs in with a passkey: the system sheet offers the Stokd passkey, Face ID opens it, and the server
 * checks the signature and starts the session. Throws on cancel, when there is no passkey, or on failure.
 */
export async function signInWithPasskeyCredential(): Promise<Session> {
  const lib = load();
  if (!lib) throw new Error('Passkeys need a newer build of Stokd.');
  const options = await passkeyLoginOptions();
  const request: PasskeyGetRequest = {
    challenge: options.challenge,
    rpId: options.rpId,
    timeout: options.timeout,
    userVerification: options.userVerification ?? 'required',
  };
  const result = await lib.Passkey.getPlatformKey(request);
  return verifyPasskeyLogin(result);
}
