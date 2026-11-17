import './polyfills';

import { Buffer } from 'buffer';
import { createPublicClient, http, type Chain } from 'viem';
import { base, baseSepolia } from 'viem/chains';

import { checkEmail, getSignInMessage, signOut as endSession, verifySignIn, type Session } from './api';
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

/** The domain the passkey belongs to (it serves the apple-app-site-association file). */
const RELYING_PARTY = 'https://www.stokdapp.xyz';

/** Makes sure the wallet exists, then has it sign the server's sign-in message. */
async function finishSignIn(): Promise<Session> {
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

/**
 * Main sign-in: one "Continue with passkey". If the person already has a passkey for Stokd it logs
 * them in; if none is found it creates the passkey and the account. Face ID either way, and nothing
 * opens another app.
 */
export async function continueWithPasskey(): Promise<Session> {
  await waitFor((b) => b.ready, 15_000, 'Starting up');
  try {
    await bridge().login(RELYING_PARTY);
  } catch (e) {
    if (isUserCancel(e)) throw e;
    await bridge().signup(RELYING_PARTY);
  }
  return finishSignIn();
}

/** Secondary sign-in, step one: emails a one-time code. */
export async function sendEmailCode(email: string) {
  await waitFor((b) => b.ready, 15_000, 'Starting up');
  // Already signed in (they went back from a later step): no new code is needed.
  if (bridge().signedIn) return;
  // Real inboxes only: the server rejects typos, throwaway domains and domains that cannot receive mail.
  const checked = await checkEmail(email.trim());
  await bridge().sendCode(checked);
}

/** Secondary sign-in, step two: the code signs in to the same kind of in-app wallet. */
export async function signInWithEmailCode(email: string, code: string): Promise<Session> {
  await waitFor((b) => b.ready, 15_000, 'Starting up');
  // A code works once. If they already verified and came back to this screen, Privy refuses it
  // ("Already logged in"), so just carry on with the session they have.
  if (!bridge().signedIn) await bridge().loginWithCode(email.trim(), code.trim());
  return finishSignIn();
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
    try {
      last = (await provider.request({
        method: 'eth_sendTransaction',
        params: [{ from: wallet.address, to: c.to, data, value: hex(c.value ?? '0'), chainId: hex(chainId) }],
      })) as string;
    } catch (err) {
      throw await explainSendError(err, client, wallet.address as `0x${string}`, chain);
    }
    const receipt = await client.waitForTransactionReceipt({ hash: last as `0x${string}`, timeout: 90_000 });
    if (receipt.status !== 'success') throw new Error('The transaction failed on the network. Nothing was spent beyond gas.');
  }
  return last;
}

/**
 * Privy's send error is the whole raw request, which says nothing about why. Check the one thing that
 * most often goes wrong (no ETH for gas on this network) and say it plainly.
 */
async function explainSendError(err: unknown, client: ReturnType<typeof createPublicClient>, address: `0x${string}`, chain: Chain) {
  if (isUserCancel(err)) return err;
  const short = `${address.slice(0, 6)}…${address.slice(-4)}`;
  try {
    if ((await client.getBalance({ address })) === 0n) {
      return new Error(`Your wallet (${short}) has no ${chain.name} ETH to pay gas yet. Add a little to it and try again.`);
    }
  } catch {
    /* fall through to the generic message */
  }
  const first = ((err as { message?: string })?.message ?? '').split('\n')[0]?.trim();
  return new Error(`${first || 'The transaction could not be sent'} (wallet ${short} on ${chain.name}).`);
}

/** True when this device is signed in to Privy and has its in-app wallet. */
export async function hasInAppWallet(): Promise<boolean> {
  try {
    await waitFor((b) => b.ready, 15_000, 'Starting up');
    return await waitFor((b) => b.signedIn && !!b.wallets[0], 4_000, 'Wallet').then(() => true);
  } catch {
    return false;
  }
}
