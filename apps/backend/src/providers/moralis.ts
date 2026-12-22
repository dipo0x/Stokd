/**
 * Moralis, once MORALIS_API_KEY is set (free plan). A different company on different servers from Alchemy and
 * Blockscout, so it is the backup when they are down, and it adds what they don't have:
 *
 *   tokens         every ERC-20 a wallet holds on Base, with a USD price (backup for routes/positions.ts)
 *   profitability  average cost, money put in and realised profit per token, worked out from the wallet's own swaps
 *   streams        a second "money moved" webhook (routes/webhooks.ts), so live updates survive an Alchemy outage
 *
 * Transfer history lives in market/transfers.ts with the other providers. The key is a header: never log headers.
 */
import { timingSafeEqual } from 'node:crypto';
import { keccak256, toBytes } from 'viem';

import { env, log as rootLog } from '../env.js';
import type { WatchedTransfer } from './alchemy.js';

const log = rootLog.child({ mod: 'moralis' });

const TIMEOUT_MS = 8_000;
const API = 'https://deep-index.moralis.io/api/v2.2';

export const moralisOn = () => Boolean(env.MORALIS_API_KEY);

async function get<T>(path: string, query: URLSearchParams): Promise<T> {
  const key = env.MORALIS_API_KEY;
  if (!key) throw new Error('moralis is not configured');
  const res = await fetch(`${API}${path}?${query}`, { headers: { accept: 'application/json', 'x-api-key': key }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    throw new Error(`moralis ${path.split('/').slice(-1)[0]} returned ${res.status}`);
  }
  return (await res.json()) as T;
}

// ---------------------------------------------------------------- tokens

export type MoralisToken = { token: string; raw: bigint; decimals: number; usdPrice: number | null };

/** The ERC-20s `owner` holds on Base mainnet (spam left out), with Moralis's USD price where it has one. */
export async function moralisWalletTokens(owner: string): Promise<MoralisToken[]> {
  const out: MoralisToken[] = [];
  let cursor: string | null = null;
  // Two pages (200 tokens) is far more than any Stokd wallet holds.
  for (let page = 0; page < 2; page++) {
    const q = new URLSearchParams({ chain: 'base', exclude_spam: 'true', limit: '100' });
    if (cursor) q.set('cursor', cursor);
    const r = await get<{ cursor?: string | null; result?: { token_address?: string; balance?: string; decimals?: number | string; usd_price?: number | null }[] }>(
      `/wallets/${owner}/tokens`,
      q,
    );
    for (const t of r.result ?? []) {
      if (!t.token_address || !t.balance) continue;
      const raw = BigInt(t.balance);
      if (raw <= 0n) continue;
      out.push({ token: t.token_address.toLowerCase(), raw, decimals: Number(t.decimals ?? 18), usdPrice: typeof t.usd_price === 'number' && t.usd_price > 0 ? t.usd_price : null });
    }
    cursor = r.cursor ?? null;
    if (!cursor) break;
  }
  return out;
}

// ---------------------------------------------------------------- profitability

export type Profit = {
  /** Average price paid per token, USD. */
  avgBuyUsd: number | null;
  /** USD spent buying it, over the wallet's life. */
  investedUsd: number | null;
  /** Profit already taken by selling, USD. */
  realizedUsd: number | null;
  trades: number;
};

/** Per-token cost and realised profit for `owner` on Base, lowercase token -> Profit. Limited to `tokens` when given. */
export async function moralisProfitability(owner: string, tokens: string[] = []): Promise<Map<string, Profit>> {
  const q = new URLSearchParams({ chain: 'base' });
  for (const t of tokens.slice(0, 25)) q.append('token_addresses', t);
  const r = await get<{
    result?: {
      token_address?: string;
      avg_buy_price_usd?: string | number | null;
      total_usd_invested?: string | number | null;
      realized_profit_usd?: string | number | null;
      count_of_trades?: number | string | null;
    }[];
  }>(`/wallets/${owner}/profitability`, q);
  const num = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null);
  const out = new Map<string, Profit>();
  for (const p of r.result ?? []) {
    if (!p.token_address) continue;
    out.set(p.token_address.toLowerCase(), {
      avgBuyUsd: num(p.avg_buy_price_usd),
      investedUsd: num(p.total_usd_invested),
      realizedUsd: num(p.realized_profit_usd),
      trades: Number(p.count_of_trades ?? 0) || 0,
    });
  }
  return out;
}

// ---------------------------------------------------------------- streams (webhooks)

export const moralisStreamOn = () => Boolean(env.MORALIS_API_KEY && env.MORALIS_STREAM_ID);

/**
 * Whether `signature` (the x-signature header) is keccak256(raw body + the account's streams secret), which is how
 * Moralis signs every stream delivery.
 */
export function moralisSignatureOk(rawBody: string, signature: string | undefined, secret = env.MORALIS_STREAM_SECRET): boolean {
  if (!secret || !signature) return false;
  // Constant-time compare, so response timing can't be used to guess the signature byte by byte.
  const want = Buffer.from(keccak256(toBytes(rawBody + secret)).toLowerCase(), 'utf8');
  const got = Buffer.from(signature.toLowerCase(), 'utf8');
  return got.length === want.length && timingSafeEqual(got, want);
}

/** Adds (and removes) wallets on the stream. No-op without the stream settings. */
export async function moralisWatch(add: string[], remove: string[] = []): Promise<void> {
  if (!moralisStreamOn()) return;
  const url = `https://api.moralis-streams.com/streams/evm/${env.MORALIS_STREAM_ID}/address`;
  const send = async (method: 'POST' | 'DELETE', address: string[]) => {
    if (address.length === 0) return;
    const res = await fetch(url, {
      method,
      headers: { 'content-type': 'application/json', 'x-api-key': env.MORALIS_API_KEY! },
      body: JSON.stringify({ address }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      log.warn({ status: res.status, body: text.slice(0, 200) }, 'moralis stream address update failed');
      throw new Error(`moralis streams returned ${res.status}`);
    }
  };
  await send('POST', add);
  await send('DELETE', remove);
}

type StreamTransfer = { transactionHash?: string; logIndex?: string | number; contract?: string; from?: string; to?: string; value?: string; tokenDecimals?: string | number };

/** The ERC-20 transfers in a stream delivery on Base mainnet. The empty test delivery Moralis sends on setup gives []. */
export function moralisTransfers(body: unknown): WatchedTransfer[] {
  const b = body as { chainId?: string; erc20Transfers?: StreamTransfer[] } | null;
  if (!b || (b.chainId ?? '').toLowerCase() !== '0x2105') return [];
  const out: WatchedTransfer[] = [];
  for (const t of b.erc20Transfers ?? []) {
    if (!t.contract || !t.from || !t.to || !t.value || !t.transactionHash) continue;
    out.push({
      token: t.contract.toLowerCase(),
      from: t.from.toLowerCase(),
      to: t.to.toLowerCase(),
      raw: BigInt(t.value),
      decimals: Number(t.tokenDecimals ?? 18) || 18,
      hash: t.transactionHash.toLowerCase(),
      logIndex: Number(t.logIndex ?? 0) || 0,
    });
  }
  return out;
}
