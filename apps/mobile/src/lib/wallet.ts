import './polyfills';

import { Buffer } from 'buffer';
import * as SecureStore from 'expo-secure-store';
import { createPublicClient, createWalletClient, http, type Chain, type Hex } from 'viem';
import { english, generateMnemonic, mnemonicToAccount, type HDAccount } from 'viem/accounts';
import { base, baseSepolia } from 'viem/chains';

import { getSignInMessage, setReauth, signOut as endSession, verifySignIn, type Session } from './api';
import { sessionAddress } from './api';
import { t } from './i18n';
import { clearPin } from './pin';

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

const WALLET_KEY = 'stokd.wallet.phrase';
/** Never synced to iCloud or restored onto another phone: the phrase is the only way to move a wallet. */
const KEYCHAIN = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

let cached: HDAccount | null = null;

function accountFrom(phrase: string): HDAccount {
  return mnemonicToAccount(phrase);
}

/** The wallet kept on this phone, or null if there is none. */
async function loadAccount(): Promise<HDAccount | null> {
  if (cached) return cached;
  const phrase = await SecureStore.getItemAsync(WALLET_KEY, KEYCHAIN);
  if (!phrase) return null;
  cached = accountFrom(phrase);
  return cached;
}

async function requireAccount(): Promise<HDAccount> {
  const account = await loadAccount();
  if (!account) throw new Error(t('errors.noWalletSignIn'));
  return account;
}

// ---------------------------------------------------------------- Solana, from the same 12 words

let solanaCached: { phrase: string; secret: Uint8Array; address: string } | null = null;

/**
 * The Solana key for this wallet, from the same 12 words on the standard Solana path m/44'/501'/0'/0'
 * (SLIP-10 ed25519, what Phantom and Solflare use), so the words alone also restore it in any Solana
 * wallet. Stocks that aren't on Base are delivered here. Nothing new to back up; never leaves the phone.
 */
async function solanaKey() {
  const phrase = await SecureStore.getItemAsync(WALLET_KEY, KEYCHAIN);
  if (!phrase) throw new Error(t('errors.noWalletSignIn'));
  if (solanaCached?.phrase === phrase) return solanaCached;
  const [{ mnemonicToSeedSync }, { hmac }, { sha512 }, { ed25519 }, { base58 }] = await Promise.all([
    import('@scure/bip39'),
    import('@noble/hashes/hmac'),
    import('@noble/hashes/sha2'),
    import('@noble/curves/ed25519'),
    import('@scure/base'),
  ]);
  let I = hmac(sha512, new TextEncoder().encode('ed25519 seed'), mnemonicToSeedSync(phrase));
  for (const index of [44, 501, 0, 0]) {
    const data = new Uint8Array(37);
    data.set(I.slice(0, 32), 1); // 0x00 || key
    new DataView(data.buffer).setUint32(33, (index | 0x80000000) >>> 0); // hardened
    I = hmac(sha512, I.slice(32), data);
  }
  const secret = I.slice(0, 32);
  solanaCached = { phrase, secret, address: base58.encode(ed25519.getPublicKey(secret)) };
  return solanaCached;
}

/** This wallet's Solana address. */
export async function solanaAddress(): Promise<string> {
  return (await solanaKey()).address;
}

/** Signs `message` with this wallet's Solana key; the signature in base58. */
export async function signSolanaMessage(message: string): Promise<string> {
  const { secret } = await solanaKey();
  const [{ ed25519 }, { base58 }] = await Promise.all([import('@noble/curves/ed25519'), import('@scure/base')]);
  return base58.encode(ed25519.sign(new TextEncoder().encode(message), secret));
}

/**
 * Signs a Solana transaction (base64, as Jupiter or Stokd's server hands it out) with this wallet's Solana key,
 * in its own signature slot. Returns the signed transaction, base64. Only called for a transaction the person
 * has just approved on screen.
 */
export async function signSolanaTransaction(unsignedBase64: string): Promise<string> {
  const { secret } = await solanaKey();
  const { signTransaction } = await import('./solanaTx');
  return signTransaction(unsignedBase64, secret);
}

/** Makes a brand new wallet on this phone. Its 12 words are the only way to bring it to another phone. */
async function createWallet(): Promise<HDAccount> {
  const phrase = generateMnemonic(english);
  await SecureStore.setItemAsync(WALLET_KEY, phrase, KEYCHAIN);
  cached = accountFrom(phrase);
  return cached;
}

/** Normalises what a person typed or pasted into 12 or 24 lowercase words, or null if it can't be a phrase. */
export function cleanPhrase(raw: string): string | null {
  const words = raw.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
  return words.length === 12 || words.length === 24 ? words.join(' ') : null;
}

/** Puts a wallet back on this phone from its recovery phrase. Throws if the words aren't a valid phrase. */
async function importWallet(raw: string): Promise<HDAccount> {
  const phrase = cleanPhrase(raw);
  if (!phrase) throw new Error(t('errors.phraseLength'));
  let account: HDAccount;
  try {
    account = accountFrom(phrase);
  } catch {
    throw new Error(t('errors.phraseInvalid'));
  }
  await SecureStore.setItemAsync(WALLET_KEY, phrase, KEYCHAIN);
  cached = account;
  return account;
}

/** Has this wallet sign the server's sign-in message and starts the session. */
async function signIn(account: HDAccount): Promise<Session> {
  const message = await getSignInMessage(account.address);
  const signature = await account.signMessage({ message });
  return verifySignIn(message, signature);
}

/** Returning on this phone: the wallet is already here, so this just signs in with it. Null if there is none. */
export async function signInWithPasskey(): Promise<Session | null> {
  const account = await loadAccount();
  return account ? signIn(account) : null;
}

// The server ended the session: sign in again with the wallet on this phone, no phrase needed.
setReauth(() => signInWithPasskey());

/** Sign-up: makes the wallet on this phone and signs in with it. */
export async function createAccount(): Promise<Session> {
  const existing = await loadAccount();
  return signIn(existing ?? (await createWallet()));
}

/** New phone: brings the wallet back from its recovery phrase and signs in with it. */
export async function restoreAccount(phrase: string): Promise<Session> {
  return signIn(await importWallet(phrase));
}

/** Throws the wallet away again (used when a restore turns out to be the wrong wallet). */
export async function discardWallet() {
  cached = null;
  await SecureStore.deleteItemAsync(WALLET_KEY, KEYCHAIN).catch(() => {});
  solanaCached = null;
}

/** The 12 words. Only show them after Face ID. */
export async function recoveryPhrase(): Promise<string> {
  const phrase = await SecureStore.getItemAsync(WALLET_KEY, KEYCHAIN);
  if (!phrase) throw new Error(t('errors.noWallet'));
  return phrase;
}

/** The wallet's address. */
export async function walletAddress(): Promise<string> {
  return (await requireAccount()).address;
}

/** The address to show things for: the wallet's, or the signed-in account's on a phone that doesn't hold the wallet yet. */
export async function accountAddress(): Promise<string> {
  const account = await loadAccount().catch(() => null);
  if (account) return account.address;
  const address = await sessionAddress();
  if (!address) throw new Error(t('errors.noWalletSignIn'));
  return address;
}

/**
 * Puts the wallet back on this phone from its 12 words, for an account that's already signed in here. The words
 * must be this account's own; any other wallet is refused and nothing is stored.
 */
export async function addWallet(raw: string, expected: string | null): Promise<void> {
  const phrase = cleanPhrase(raw);
  if (!phrase) throw new Error(t('errors.phraseLength'));
  let account: HDAccount;
  try {
    account = accountFrom(phrase);
  } catch {
    throw new Error(t('errors.phraseInvalid'));
  }
  if (expected && account.address.toLowerCase() !== expected.toLowerCase()) throw new Error(t('errors.phraseOtherAccount'));
  await importWallet(phrase);
}

/** Signs out and clears the wallet from this phone. Without the recovery phrase it cannot be brought back. */
export async function signOut() {
  await endSession();
  await discardWallet();
  await clearPin();
}

/**
 * Sends calls one after another from the wallet on this phone, on `chainId`, waiting for each to land
 * before the next (a swap needs its approval mined first). Resolves with the last transaction hash;
 * throws if a call fails.
 */
export async function sendBaseCalls(calls: Call[], chainId: number = BASE_MAINNET): Promise<string> {
  const chain = CHAINS[chainId];
  if (!chain) throw new Error(t('errors.unsupportedNetwork'));
  const account = await requireAccount();
  const transport = http(RPC[chainId]);
  const client = createPublicClient({ chain, transport });
  const wallet = createWalletClient({ account, chain, transport });

  const suffix = builderSuffix();
  let last = '';
  for (let i = 0; i < calls.length; i++) {
    const c = calls[i]!;
    const data = (suffix && i === calls.length - 1 ? `${c.data}${suffix}` : c.data) as Hex;
    try {
      last = await wallet.sendTransaction({ to: c.to as Hex, data, value: BigInt(c.value ?? '0') });
    } catch (err) {
      throw await explainSendError(err, client, account.address, chain);
    }
    const receipt = await client.waitForTransactionReceipt({ hash: last as Hex, timeout: 90_000 });
    if (receipt.status !== 'success') throw new Error(t('errors.txFailed'));
  }
  return last;
}

/** The send error is a wall of request text. Check the usual cause (no ETH for gas on this network) and say it plainly. */
async function explainSendError(err: unknown, client: ReturnType<typeof createPublicClient>, address: `0x${string}`, chain: Chain) {
  const short = `${address.slice(0, 6)}…${address.slice(-4)}`;
  try {
    if ((await client.getBalance({ address })) === 0n) {
      return new Error(t('errors.noGas', { wallet: short, network: chain.name }));
    }
  } catch {
    /* fall through to the generic message */
  }
  const first = ((err as { shortMessage?: string; message?: string })?.shortMessage ?? (err as { message?: string })?.message ?? '').split('\n')[0]?.trim();
  return new Error(t('errors.sendFailed', { reason: first || t('errors.notSent'), wallet: short, network: chain.name }));
}

/** True when this phone holds a wallet. */
export async function hasWallet(): Promise<boolean> {
  try {
    return (await loadAccount()) !== null;
  } catch {
    return false;
  }
}
