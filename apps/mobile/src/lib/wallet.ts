import './polyfills';

import { EIP1193Provider, Wallets } from '@mobile-wallet-protocol/client';
import { Buffer } from 'buffer';
import * as Linking from 'expo-linking';

import { getSignInMessage, signOut as endSession, verifySignIn, type Session } from './api';

/** 84532 = Base Sepolia (demo), 8453 = Base mainnet. Must match the backend's CHAIN_ID. */
const CHAIN_ID = Number(process.env.EXPO_PUBLIC_CHAIN_ID ?? 84532);
/** Tokenized stocks and their markets live here, whichever chain the squads run on. */
const BASE_MAINNET = 8453;

/**
 * Base Account (Coinbase Smart Wallet). The passkey is created and used on keys.coinbase.com in
 * an in-app browser, which hands control back through this app's link. Expo Go's exp:// link is
 * accepted for development; a production build needs a universal link instead.
 */
const provider = new EIP1193Provider({
  metadata: { name: 'Stokd', customScheme: Linking.createURL('/'), chainIds: [...new Set([CHAIN_ID, BASE_MAINNET])] },
  wallet: Wallets.CoinbaseSmartWallet,
});

/** True when the person closed the passkey sheet themselves (EIP-1193 code 4001). */
export const isUserCancel = (err: unknown) => (err as { code?: number })?.code === 4001;

/**
 * Creates the passkey (or signs in with an existing one), then proves the address to the
 * backend with Sign-In With Ethereum: connect, then sign. Only needed once; after that the app
 * remembers the session and opens with Face ID.
 */
export async function signInWithBaseAccount(): Promise<Session> {
  const [address] = (await provider.request({ method: 'eth_requestAccounts' })) as string[];
  const message = await getSignInMessage(address);
  const signature = (await provider.request({
    method: 'personal_sign',
    params: [`0x${Buffer.from(message, 'utf8').toString('hex')}`, address],
  })) as string;
  return verifySignIn(message, signature);
}

export async function signOut() {
  await Promise.all([provider.disconnect().catch(() => {}), endSession()]);
}

type Call = { to: string; data: string; value?: string };

const hex = (n: bigint | number | string) => `0x${BigInt(n).toString(16)}`;

/**
 * ERC-8021 attribution suffix for our Base Builder Code, so Base can credit the app for what people
 * do through it. Only sent when EXPO_PUBLIC_BUILDER_CODE is set (get one at base.dev).
 */
function builderSuffix(): string | null {
  const code = process.env.EXPO_PUBLIC_BUILDER_CODE;
  if (!code) return null;
  const codes = Buffer.from(code, 'utf8');
  const marker = '80218021802180218021802180218021';
  return `0x${codes.toString('hex')}${codes.length.toString(16).padStart(2, '0')}00${marker}`;
}

/**
 * Sends a batch of calls on Base mainnet from the person's Base Account (all or nothing), through
 * the passkey sheet. Resolves with the wallet's call id once they approve; throws on cancel.
 */
export async function sendBaseCalls(calls: Call[]): Promise<string> {
  const [from] = (await provider.request({ method: 'eth_accounts' })) as string[];
  await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: hex(BASE_MAINNET) }] }).catch(() => {});
  const suffix = builderSuffix();
  const result = (await provider.request({
    method: 'wallet_sendCalls',
    params: [
      {
        version: '2.0.0',
        chainId: hex(BASE_MAINNET),
        from,
        atomicRequired: true,
        calls: calls.map((c) => ({ to: c.to, data: c.data, value: hex(c.value ?? '0') })),
        ...(suffix && { capabilities: { dataSuffix: { value: suffix, optional: true } } }),
      },
    ],
  })) as string | { id: string };
  return typeof result === 'string' ? result : result.id;
}
