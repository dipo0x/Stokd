/**
 * Alchemy, for everything it does for Stokd once ALCHEMY_API_KEY is set (free plan). Each use is a backup or an
 * upgrade, never the only way: without a key every caller falls back to what it did before.
 *
 *   rpc        Base (and Base Sepolia) RPC, put ahead of the public endpoint in chain/client.ts and chain/market.ts
 *   solana     Solana RPC, ahead of the public endpoint (same methods, so share counts are read the same way)
 *   prices     USD prices by token address, a display-only backup where no Chainlink feed prices a holding
 *   balances   every ERC-20 a wallet holds, in one call (routes/positions.ts)
 *   notify     the Address Activity webhook: tells the API the moment money moves (routes/webhooks.ts)
 *   gas        Gas Manager, a second paymaster behind the CDP one (routes/paymaster.ts)
 *
 * Transfer history (alchemy_getAssetTransfers) lives in market/transfers.ts with the other providers.
 * The key is part of every URL here, so no URL from this file is ever logged or sent to a client.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

import { env, log as rootLog } from '../env.js';

const log = rootLog.child({ mod: 'alchemy' });

const TIMEOUT_MS = 8_000;

export const alchemyOn = () => Boolean(env.ALCHEMY_API_KEY);

const HOST = { 8453: 'base-mainnet', 84532: 'base-sepolia', solana: 'solana-mainnet' } as const;

/** Alchemy's RPC URL for a chain, or null without a key. Carries the key: never log it. */
export function alchemyRpcUrl(chain: keyof typeof HOST): string | null {
  return env.ALCHEMY_API_KEY ? `https://${HOST[chain]}.g.alchemy.com/v2/${env.ALCHEMY_API_KEY}` : null;
}

const PUBLIC_SOLANA = 'https://api.mainnet-beta.solana.com';

/** The Solana RPC set on purpose in SOLANA_RPC_URL, if any (it always wins). */
const chosenSolana = env.SOLANA_RPC_URL !== PUBLIC_SOLANA ? env.SOLANA_RPC_URL : null;

let solanaCheck: { at: number; ok: boolean } | null = null;
const SOLANA_RECHECK_MS = 10 * 60_000;

/**
 * The Solana RPC to use: one set on purpose in SOLANA_RPC_URL wins; otherwise Alchemy's when there is a key and it
 * answers (the network has to be switched on for the Alchemy app, and the public endpoint is heavily rate limited);
 * otherwise the public one. Alchemy is re-checked every 10 minutes, so switching Solana on in the dashboard takes
 * effect without a deploy.
 */
export async function solanaRpc(): Promise<string> {
  if (chosenSolana) return chosenSolana;
  const url = alchemyRpcUrl('solana');
  if (!url) return PUBLIC_SOLANA;
  if (!solanaCheck || Date.now() - solanaCheck.at > SOLANA_RECHECK_MS) {
    const ok = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getSlot', params: [] }),
      signal: AbortSignal.timeout(3_000),
    })
      .then(async (r) => r.ok && typeof ((await r.json()) as { result?: unknown }).result === 'number')
      .catch(() => false);
    if (solanaCheck?.ok !== ok) log.info({ alchemySolana: ok }, ok ? 'Solana reads go through Alchemy' : 'Alchemy Solana not answering (is Solana switched on for the app?), using the public RPC');
    solanaCheck = { at: Date.now(), ok };
  }
  return solanaCheck.ok ? url : PUBLIC_SOLANA;
}

async function rpc<T>(chain: keyof typeof HOST, method: string, params: unknown[]): Promise<T> {
  const url = alchemyRpcUrl(chain);
  if (!url) throw new Error('alchemy is not configured');
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    throw new Error(`alchemy ${method} returned ${res.status}`);
  }
  const json = (await res.json()) as { result?: T; error?: { message?: string } };
  if (json.error || json.result === undefined) throw new Error(`alchemy ${method}: ${json.error?.message ?? 'no result'}`);
  return json.result;
}

// ---------------------------------------------------------------- balances

/**
 * Raw balances (base units) of `tokens` held by `owner` on Base mainnet, lowercase address -> amount, zeros left
 * out. One call per 100 tokens.
 */
export async function alchemyTokenBalances(owner: string, tokens: string[]): Promise<Map<string, bigint>> {
  const out = new Map<string, bigint>();
  for (let i = 0; i < tokens.length; i += 100) {
    const chunk = tokens.slice(i, i + 100);
    const r = await rpc<{ tokenBalances: { contractAddress: string; tokenBalance: string | null; error?: unknown }[] }>(8453, 'alchemy_getTokenBalances', [owner, chunk]);
    for (const b of r.tokenBalances) {
      if (!b.tokenBalance || b.error) continue;
      const raw = BigInt(b.tokenBalance);
      if (raw > 0n) out.set(b.contractAddress.toLowerCase(), raw);
    }
  }
  return out;
}

// ---------------------------------------------------------------- prices

/**
 * USD price per token for Base mainnet tokens, from Alchemy's Prices API: lowercase address -> price. Tokens it has
 * no price for are left out. For display only (a holding's value); never for a money decision.
 */
export async function alchemyPrices(tokens: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!env.ALCHEMY_API_KEY || tokens.length === 0) return out;
  // The API takes up to 25 addresses a request.
  for (let i = 0; i < tokens.length; i += 25) {
    const chunk = tokens.slice(i, i + 25);
    const res = await fetch(`https://api.g.alchemy.com/prices/v1/${env.ALCHEMY_API_KEY}/tokens/by-address`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ addresses: chunk.map((address) => ({ network: 'base-mainnet', address })) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw new Error(`alchemy prices returned ${res.status}`);
    }
    const json = (await res.json()) as { data?: { address?: string; prices?: { currency?: string; value?: string }[]; error?: unknown }[] };
    for (const d of json.data ?? []) {
      const usd = d.prices?.find((p) => p.currency?.toLowerCase() === 'usd');
      const v = usd?.value ? Number(usd.value) : NaN;
      if (d.address && Number.isFinite(v) && v > 0) out.set(d.address.toLowerCase(), v);
    }
  }
  return out;
}

// ---------------------------------------------------------------- notify (webhooks)

export const alchemyNotifyOn = () => Boolean(env.ALCHEMY_AUTH_TOKEN && env.ALCHEMY_WEBHOOK_ID);

/**
 * Whether `signature` (the X-Alchemy-Signature header) is the HMAC-SHA256 of the raw body with the webhook's
 * signing key. Constant time.
 */
export function alchemySignatureOk(rawBody: string, signature: string | undefined, signingKey = env.ALCHEMY_WEBHOOK_SIGNING_KEY): boolean {
  if (!signingKey || !signature) return false;
  const want = createHmac('sha256', signingKey).update(rawBody, 'utf8').digest();
  let got: Buffer;
  try {
    got = Buffer.from(signature, 'hex');
  } catch {
    return false;
  }
  return got.length === want.length && timingSafeEqual(got, want);
}

/** Adds (and removes) wallets on the Address Activity webhook. No-op without the notify settings. */
export async function alchemyWatch(add: string[], remove: string[] = []): Promise<void> {
  if (!alchemyNotifyOn() || (add.length === 0 && remove.length === 0)) return;
  const res = await fetch('https://dashboard.alchemy.com/api/update-webhook-addresses', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', 'X-Alchemy-Token': env.ALCHEMY_AUTH_TOKEN! },
    body: JSON.stringify({ webhook_id: env.ALCHEMY_WEBHOOK_ID, addresses_to_add: add, addresses_to_remove: remove }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    log.warn({ status: res.status, body: text.slice(0, 200) }, 'alchemy webhook address update failed');
    throw new Error(`alchemy notify returned ${res.status}`);
  }
}

/** One ERC-20 movement from an Address Activity webhook. Addresses lowercase. */
export type WatchedTransfer = { token: string; from: string; to: string; raw: bigint; decimals: number; hash: string; logIndex: number };

type AlchemyActivity = {
  fromAddress?: string;
  toAddress?: string;
  hash?: string;
  category?: string;
  rawContract?: { rawValue?: string; address?: string; decimals?: number | string };
  log?: { logIndex?: string | number; removed?: boolean };
};

/** The ERC-20 transfers in an Address Activity payload (ETH moves and removed logs are skipped). */
export function alchemyTransfers(body: unknown): WatchedTransfer[] {
  const b = body as { type?: string; event?: { network?: string; activity?: AlchemyActivity[] } } | null;
  if (b?.type !== 'ADDRESS_ACTIVITY' || b.event?.network !== 'BASE_MAINNET') return [];
  const out: WatchedTransfer[] = [];
  for (const a of b.event.activity ?? []) {
    if (a.category !== 'token' || a.log?.removed) continue;
    const token = a.rawContract?.address;
    const raw = a.rawContract?.rawValue;
    if (!token || !raw || !a.fromAddress || !a.toAddress || !a.hash) continue;
    const li = a.log?.logIndex;
    out.push({
      token: token.toLowerCase(),
      from: a.fromAddress.toLowerCase(),
      to: a.toAddress.toLowerCase(),
      raw: BigInt(raw),
      decimals: Number(a.rawContract?.decimals ?? 18),
      hash: a.hash.toLowerCase(),
      logIndex: typeof li === 'string' ? Number.parseInt(li, li.startsWith('0x') ? 16 : 10) || 0 : (li ?? 0),
    });
  }
  return out;
}

// ---------------------------------------------------------------- gas manager

export const alchemyGasOn = () => Boolean(env.ALCHEMY_API_KEY && env.ALCHEMY_GAS_POLICY_ID);
