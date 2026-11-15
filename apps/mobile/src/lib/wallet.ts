import './polyfills';

import { EIP1193Provider, Wallets } from '@mobile-wallet-protocol/client';
import { Buffer } from 'buffer';
import * as Linking from 'expo-linking';

import { getSignInMessage, getSignInNonce, reportAuthDiag, signOut as endSession, verifySignIn, type Session } from './api';

/** Base mainnet. */
const CHAIN_ID = 8453;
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

type WalletConnectResult = {
  accounts?: { address: string; capabilities?: { signInWithEthereum?: { message: string; signature: string } } }[];
};

/** A short description of a reply's shape, for diagnostics: keys and lengths, never values. */
function shapeOf(v: unknown): string {
  if (Array.isArray(v)) return `array(${v.length})`;
  if (v && typeof v === 'object') return `object{${Object.keys(v).join(',')}}`;
  return typeof v;
}

/**
 * Signs in with the passkey and proves the address to the backend with Sign-In With Ethereum.
 *
 * First choice is ONE trip to the passkey sheet: `wallet_connect` connects and returns the signed
 * message together. If the wallet answers without a signature, or does not support that, it falls back
 * to connect then sign, keeping the connection it already has so the person is not asked to connect
 * twice. Either way it is needed once per device; afterwards the app opens with Face ID.
 */
export async function signInWithBaseAccount(): Promise<Session> {
  const nonce = await getSignInNonce();
  let address: string | undefined;
  try {
    const result = (await provider.request({
      method: 'wallet_connect',
      params: [{ version: '1', capabilities: { signInWithEthereum: { nonce, chainId: `0x${CHAIN_ID.toString(16)}` } } }],
    })) as WalletConnectResult;
    address = result.accounts?.[0]?.address;
    const siwe = result.accounts?.[0]?.capabilities?.signInWithEthereum;
    reportAuthDiag('connect_reply', `${shapeOf(result)} siwe=${!!siwe?.signature}`);
    if (siwe?.message && siwe.signature) {
      try {
        return await verifySignIn(siwe.message, siwe.signature);
      } catch (err) {
        reportAuthDiag('verify_failed', err instanceof Error ? err.message : String(err));
        // Fall through: sign a message of our own on the connection that already exists.
      }
    }
  } catch (err) {
    if (isUserCancel(err)) throw err;
    const e = err as { code?: number; message?: string };
    reportAuthDiag('connect_error', `${e.code ?? ''} ${e.message ?? String(err)}`);
  }

  // Fallback: connect (instant when already connected), then sign the server's own message.
  const [account] = address ? [address] : ((await provider.request({ method: 'eth_requestAccounts' })) as string[]);
  const message = await getSignInMessage(account!);
  const signature = (await provider.request({
    method: 'personal_sign',
    params: [`0x${Buffer.from(message, 'utf8').toString('hex')}`, account],
  })) as string;
  reportAuthDiag('fallback_signed');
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
