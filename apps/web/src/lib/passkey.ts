'use client';

/**
 * Signing in on the website with the same passkey the iPhone app made. It lives in iCloud Keychain, so a
 * Mac signed in to the same Apple account offers it straight away; any other computer can use the phone
 * through the browser's own "use a phone" QR.
 *
 * The passkeys belong to www.stokdapp.xyz, so this only works on that site (not on localhost or previews).
 */
import { api } from './api';

const RP_HOST = /(^|\.)stokdapp\.xyz$/;

/** True when this browser can use a passkey here. */
export function passkeysAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  return !!window.PublicKeyCredential && RP_HOST.test(window.location.hostname);
}

const fromB64url = (s: string) => {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=');
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
};
const toB64url = (buf: ArrayBuffer | null) => {
  if (!buf) return undefined;
  let s = '';
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

/** The person closed the browser's passkey sheet, or it timed out. */
export const isPasskeyCancel = (err: unknown) => (err as { name?: string })?.name === 'NotAllowedError';

/** Asks the browser for the Stokd passkey and returns the session the server starts for it. */
export async function signInWithPasskey() {
  const options = await api.passkeyLoginOptions();
  const credential = (await navigator.credentials.get({
    publicKey: {
      challenge: fromB64url(options.challenge),
      rpId: options.rpId,
      timeout: options.timeout,
      userVerification: options.userVerification ?? 'required',
      allowCredentials: [],
    },
  })) as PublicKeyCredential | null;
  if (!credential) throw Object.assign(new Error('cancelled'), { name: 'NotAllowedError' });
  const r = credential.response as AuthenticatorAssertionResponse;
  return api.passkeyLoginVerify({
    id: credential.id,
    rawId: toB64url(credential.rawId),
    type: credential.type,
    response: {
      clientDataJSON: toB64url(r.clientDataJSON),
      authenticatorData: toB64url(r.authenticatorData),
      signature: toB64url(r.signature),
      userHandle: toB64url(r.userHandle),
    },
    clientExtensionResults: credential.getClientExtensionResults(),
  });
}
