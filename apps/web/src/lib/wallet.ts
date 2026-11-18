'use client';

/** The Base Account passkey wallet in the browser: one provider, and a way to send a batch of calls. */
import type { Hex } from 'viem';

export type Call = { to: string; data: string; value?: string };

const BASE_HEX = '0x2105';
let provider: Awaited<ReturnType<Awaited<ReturnType<typeof load>>['getProvider']>> | null = null;

async function load() {
  const { createBaseAccountSDK } = await import('@base-org/account');
  // Base Sepolia too: squads (and the agents' spend permission) run there while testing.
  return createBaseAccountSDK({ appName: 'Stokd', appChainIds: [8453, 84532] });
}

export async function walletProvider() {
  if (!provider) provider = (await load()).getProvider();
  return provider;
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
  const p = await walletProvider();
  const normalised = calls.map((c) => ({ to: c.to as Hex, data: c.data as Hex, value: (c.value && c.value !== '0' ? `0x${BigInt(c.value).toString(16)}` : '0x0') as Hex }));
  try {
    const res = (await p.request({
      method: 'wallet_sendCalls',
      params: [{ version: '2.0.0', chainId: BASE_HEX, from, atomicRequired: false, calls: normalised }],
    })) as { id?: string } | string;
    return typeof res === 'string' ? res : (res.id ?? '');
  } catch (err) {
    if (isUserCancel(err)) throw err;
    // Older wallets: send them one by one.
    let last = '';
    for (const c of normalised) {
      last = (await p.request({ method: 'eth_sendTransaction', params: [{ from, to: c.to, data: c.data, value: c.value }] })) as string;
    }
    return last;
  }
}
