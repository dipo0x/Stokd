'use client';

/**
 * Passkeys on the website: making a new account with one (the passkey becomes the account's wallet), and
 * signing in with it or with the one the iPhone app made. They live in iCloud Keychain (or Google Password
 * Manager), so a Mac signed in to the same Apple account offers them straight away; any other computer can
 * use the phone through the browser's own "use a phone" QR.
 *
 * The passkeys belong to www.stokdapp.xyz, so this only works on that host (not the bare domain, localhost
 * or previews: the browser refuses a passkey for a site it isn't on).
 */
import { api } from './api';

const RP_HOST = /^www\.stokdapp\.xyz$/;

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

/** The browser can't make a passkey here (no WebAuthn, or not on www.stokdapp.xyz). */
export class PasskeyUnavailable extends Error {}

/**
 * Makes a new Stokd account: the browser saves a passkey (Face ID, Touch ID, Windows Hello or a phone), and
 * the server opens an account whose wallet that passkey owns. Returns the new session; the profile comes next.
 */
export async function createPasskeyAccount() {
  if (!passkeysAvailable()) throw new PasskeyUnavailable('Passkeys work on www.stokdapp.xyz.');
  const o = await api.passkeySignupOptions();
  const credential = (await navigator.credentials.create({
    publicKey: {
      challenge: fromB64url(o.challenge),
      rp: o.rp,
      user: { id: fromB64url(o.user.id), name: o.user.name, displayName: o.user.displayName },
      pubKeyCredParams: o.pubKeyCredParams,
      timeout: o.timeout,
      excludeCredentials: (o.excludeCredentials ?? []).map((c) => ({ id: fromB64url(c.id), type: c.type, transports: c.transports as AuthenticatorTransport[] })),
      authenticatorSelection: o.authenticatorSelection,
      attestation: o.attestation ?? 'none',
    },
  })) as PublicKeyCredential | null;
  if (!credential) throw Object.assign(new Error('cancelled'), { name: 'NotAllowedError' });
  const r = credential.response as AuthenticatorAttestationResponse;
  return api.passkeySignupVerify({
    id: credential.id,
    rawId: toB64url(credential.rawId),
    type: credential.type,
    authenticatorAttachment: credential.authenticatorAttachment ?? undefined,
    response: {
      clientDataJSON: toB64url(r.clientDataJSON),
      attestationObject: toB64url(r.attestationObject),
      transports: r.getTransports?.() ?? [],
    },
    clientExtensionResults: credential.getClientExtensionResults(),
  });
}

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
