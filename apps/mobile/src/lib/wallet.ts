import './polyfills';

import { Buffer } from 'buffer';
import { createPublicClient, http, type Chain } from 'viem';
import { base, baseSepolia } from 'viem/chains';

import { getSignInMessage, signOut as endSession, verifySignIn, type Session } from './api';
import { bridge, waitFor } from './privyBridge';

/** Tokenized stocks and their markets live here, whichever chain the squads run on. */
const BASE_MAINNET = 8453;

const CHAINS: Record<number, Chain> = { [base.id]: base, [baseSepolia.id]: baseSepolia };
const RPC: Record<number, string> = { 8453: 'https://mainnet.base.org', 84532: 'https://sepolia.base.org' };

/** True when the person turned the request down themselves. */
export const isUserCancel = (err: unknown) => {
  const e = err as { code?: number | string; message?: string };
  return e?.code === 4001 || e?.code === 'ACTION_REJECTED' || /user rejected|user denied/i.test(e?.message ?? '');
};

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
  return `${codes.toString('hex')}${codes.length.toString(16).padStart(2, '0')}00${marker}`;
}

/** Emails a one-time code. Step one of signing in. */
export async function sendEmailCode(email: string) {
  await waitFor((b) => b.ready, 15_000, 'Starting up');
  await bridge().sendCode(email.trim());
}

/**
 * Step two: the code signs the person in to their in-app wallet (created the first time), then the
 * wallet signs the server's sign-in message so the backend knows which address is theirs. Nothing
 * here opens another app. Needed once per device; afterwards the app opens with Face ID.
 */
export async function signInWithEmailCode(email: string, code: string): Promise<Session> {
  await waitFor((b) => b.ready, 15_000, 'Starting up');
  await bridge().loginWithCode(email.trim(), code.trim());

  // The wallet is made at sign-up; if it isn't there a moment later, ask for one.
  let asked = false;
  const wallet = await waitFor(
    (b) => {
      if (b.wallets[0]) return b.wallets[0];
      if (!asked) {
        asked = true;
        void b.createWallet().catch(() => {});
      }
      return null;
    },
    30_000,
    'Creating your wallet',
  );

  const provider = await wallet.getProvider();
  const message = await getSignInMessage(wallet.address);
  const signature = (await provider.request({ method: 'personal_sign', params: [message, wallet.address] })) as string;
  return verifySignIn(message, signature);
}

/** The in-app wallet's address, once it is ready. */
export async function walletAddress(): Promise<string> {
  const wallet = await waitFor((b) => b.ready && b.signedIn && b.wallets[0], 20_000, 'Opening your wallet');
  return wallet.address;
}

export async function signOut() {
  await Promise.all([bridge().logout().catch(() => {}), endSession()]);
}

/**
 * Sends calls one after another from the person's in-app wallet on `chainId`, waiting for each to
 * land before the next (a swap needs its approval mined first). Resolves with the last transaction
 * hash; throws if the person declines or a call fails.
 */
export async function sendBaseCalls(calls: Call[], chainId: number = BASE_MAINNET): Promise<string> {
  const chain = CHAINS[chainId];
  if (!chain) throw new Error('Unsupported network');
  const wallet = await waitFor((b) => b.ready && b.signedIn && b.wallets[0], 20_000, 'Opening your wallet');
  const provider = await wallet.getProvider();
  await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: hex(chainId) }] });

  const client = createPublicClient({ chain, transport: http(RPC[chainId]) });
  const suffix = builderSuffix();
  let last = '';
  for (let i = 0; i < calls.length; i++) {
    const c = calls[i]!;
    const data = suffix && i === calls.length - 1 ? `${c.data}${suffix}` : c.data;
    last = (await provider.request({
      method: 'eth_sendTransaction',
      params: [{ from: wallet.address, to: c.to, data, value: hex(c.value ?? '0'), chainId: hex(chainId) }],
    })) as string;
    const receipt = await client.waitForTransactionReceipt({ hash: last as `0x${string}`, timeout: 90_000 });
    if (receipt.status !== 'success') throw new Error('The transaction failed on the network. Nothing was spent beyond gas.');
  }
  return last;
}
