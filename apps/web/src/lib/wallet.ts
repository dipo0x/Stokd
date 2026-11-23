'use client';

/** The Base Account passkey wallet in the browser: one provider, and a way to send a batch of calls. */
import type { Hex } from 'viem';

import { translate } from './i18n';

export type Call = { to: string; data: string; value?: string };

const BASE_HEX = '0x2105';
let provider: Awaited<ReturnType<Awaited<ReturnType<typeof load>>['getProvider']>> | null = null;

async function load() {
  const { createBaseAccountSDK } = await import('@base-org/account');
  // Base Sepolia too: squads (and the agents' spend permission) run there while testing.
  // Telemetry off: the SDK runs it by injecting an inline <script>, which the site's CSP blocks by design.
  return createBaseAccountSDK({ appName: 'Stokd', appChainIds: [8453, 84532], preference: { telemetry: false } });
}

/**
 * How this browser signed in. Only 'wallet' (the Base Account in this browser) can sign here. A passkey or
 * phone sign-in is the account that lives in the iPhone app, whose key never leaves the phone.
 */
export type SignInMethod = 'wallet' | 'passkey' | 'phone';
const METHOD_KEY = 'stokd:signin';

export function signInMethod(): SignInMethod {
  try {
    const v = localStorage.getItem(METHOD_KEY);
    if (v === 'passkey' || v === 'phone') return v;
  } catch {}
  return 'wallet';
}

export function setSignInMethod(method: SignInMethod | null) {
  try {
    if (method) localStorage.setItem(METHOD_KEY, method);
    else localStorage.removeItem(METHOD_KEY);
  } catch {}
}

/** Thrown when a trade is started in a browser that can't sign for this account. */
export class NeedsPhoneError extends Error {
  constructor() {
    super(translate('signin.approveOnPhone'));
    this.name = 'NeedsPhoneError';
  }
}

/** Throws unless this browser holds the account's wallet. Call before anything that signs. */
export function assertCanSign() {
  if (signInMethod() !== 'wallet') throw new NeedsPhoneError();
}

export async function walletProvider() {
  if (!provider) provider = (await load()).getProvider();
  return provider;
}

/**
 * Stokd's Base Builder Code as an ERC-8021 data suffix (codes, their length, schema 0, the marker), so Base
 * credits the app for what people do through it. Contracts ignore the extra calldata. Public by design.
 */
const BUILDER_CODE = process.env.NEXT_PUBLIC_BUILDER_CODE ?? 'bc_rncudwr8';
const ERC_8021_MARKER = '80218021802180218021802180218021';
export function builderSuffix(): Hex | null {
  if (!BUILDER_CODE) return null;
  const codes = new TextEncoder().encode(BUILDER_CODE);
  const hex = Array.from(codes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `0x${hex}${codes.length.toString(16).padStart(2, '0')}00${ERC_8021_MARKER}` as Hex;
}

export const isUserCancel = (err: unknown) => {
  const e = err as { code?: number; message?: string };
  return e?.code === 4001 || /rejected|denied|cancel/i.test(e?.message ?? '');
};

/**
 * Sends calls from the signed-in wallet on Base. Uses one batched `wallet_sendCalls` when the wallet
 * supports it (one passkey tap for approve + swap), else one transaction after another.
 */
export async function sendCalls(from: string, calls: Call[]): Promise<string> {
  assertCanSign();
  const p = await walletProvider();
  const normalised = calls.map((c) => ({ to: c.to as Hex, data: c.data as Hex, value: (c.value && c.value !== '0' ? `0x${BigInt(c.value).toString(16)}` : '0x0') as Hex }));
  const suffix = builderSuffix();
  try {
    const res = (await p.request({
      method: 'wallet_sendCalls',
      params: [
        {
          version: '2.0.0',
          chainId: BASE_HEX,
          from,
          atomicRequired: false,
          calls: normalised,
          // Wallets that don't know this capability ignore it (optional), so it can never block a send.
          ...(suffix ? { capabilities: { dataSuffix: { value: suffix, optional: true } } } : {}),
        },
      ],
    })) as { id?: string } | string;
    return typeof res === 'string' ? res : (res.id ?? '');
  } catch (err) {
    if (isUserCancel(err)) throw err;
    // Older wallets: send them one by one, with the code on the last one (the one that carries the trade).
    let last = '';
    for (const [i, c] of normalised.entries()) {
      const data = suffix && i === normalised.length - 1 ? (`${c.data}${suffix.slice(2)}` as Hex) : c.data;
      last = (await p.request({ method: 'eth_sendTransaction', params: [{ from, to: c.to, data, value: c.value }] })) as string;
    }
    return last;
  }
}
