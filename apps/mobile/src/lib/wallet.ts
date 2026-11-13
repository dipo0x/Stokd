import './polyfills';

import { EIP1193Provider, Wallets } from '@mobile-wallet-protocol/client';
import { Buffer } from 'buffer';
import * as Linking from 'expo-linking';

import { getSignInMessage, signOut as endSession, verifySignIn, type Session } from './api';

/** 84532 = Base Sepolia (demo), 8453 = Base mainnet. Must match the backend's CHAIN_ID. */
const CHAIN_ID = Number(process.env.EXPO_PUBLIC_CHAIN_ID ?? 84532);

/**
 * Base Account (Coinbase Smart Wallet). The passkey is created and used on keys.coinbase.com in
 * an in-app browser, which hands control back through this app's link. Expo Go's exp:// link is
 * accepted for development; a production build needs a universal link instead.
 */
const provider = new EIP1193Provider({
  metadata: { name: 'Stokd', customScheme: Linking.createURL('/'), chainIds: [CHAIN_ID] },
  wallet: Wallets.CoinbaseSmartWallet,
});

/** True when the person closed the passkey sheet themselves (EIP-1193 code 4001). */
export const isUserCancel = (err: unknown) => (err as { code?: number })?.code === 4001;

/**
 * Creates the passkey (or signs in with an existing one), then proves the address to the
 * backend with Sign-In With Ethereum. Two short trips to the passkey sheet: connect, then sign.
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
