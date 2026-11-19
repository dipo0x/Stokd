/**
 * Buying and selling a tokenized stock on Base: a USDC <-> token swap routed by Velora (ParaSwap's
 * public API, no key) across Aerodrome, Uniswap and the rest. We never hold funds or sign: this only
 * works out the quote and the calls the person's own wallet then sends.
 */
import { encodeFunctionData, erc20Abi, type Address, type Hex } from 'viem';

import { HttpError } from '../http.js';
import { BASE_USDC } from './dex.js';
import { backoff } from './fetch.js';

const API = 'https://api.paraswap.io';
const NETWORK = 8453;
/**
 * Velora (ParaSwap) Augustus V6.2 on Base: the only contract a swap may approve or call. The apps check the
 * same address before signing (swapGuard); checking here too covers the paths with no wallet-side guard
 * (a contract swapping for someone: Squad.fill, Allowance.buy) and means a wrong answer from the router API
 * is refused before it ever reaches a wallet. A new router version must be changed here on purpose.
 */
const ROUTER = '0x6a000f20005980200259b80c5102003040001068';
const USDC_DECIMALS = 6;

export type Side = 'buy' | 'sell';
export type Call = { to: Address; data: Hex; value: string };

type PriceRoute = {
  srcAmount: string;
  destAmount: string;
  destAmountAfterFee?: string;
  srcUSD?: string;
  destUSD?: string;
  gasCostUSD?: string;
  tokenTransferProxy: Address;
  bestRoute: { swaps: { swapExchanges: { exchange: string; percent: number }[] }[] }[];
};

export type Quote = {
  side: Side;
  /** What goes in and what comes out, in each token's base units. */
  amountIn: string;
  amountOut: string;
  /** Output the swap must beat or it reverts (slippage guard). */
  minOut: string;
  /** Tokens per dollar change versus fair value, in percent (negative = you lose that much to the pool). */
  priceImpactPct: number | null;
  gasUsd: number | null;
  venues: string[];
  slippageBps: number;
};

/**
 * One call to Velora. A quote (GET) is idempotent, so a dropped connection or a 5xx/429 gets one more
 * try after a short jittered pause; building the transaction (POST) is never retried here.
 */
async function velora<T>(path: string, init?: RequestInit): Promise<T> {
  const idempotent = !init?.method || init.method === 'GET';
  let res: Response | null = null;
  for (let attempt = 0; attempt < (idempotent ? 2 : 1); attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, backoff(attempt, 300, 1_500)));
    try {
      res = await fetch(`${API}${path}`, { ...init, signal: AbortSignal.timeout(10_000) });
    } catch {
      if (!idempotent || attempt === 1) throw new HttpError(502, 'router_unavailable', 'The swap router did not answer. Try again.');
      continue;
    }
    if (!(idempotent && (res.status === 429 || res.status >= 500))) break;
  }
  if (!res) throw new HttpError(502, 'router_unavailable', 'The swap router did not answer. Try again.');
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    const msg = String(body.error ?? res.status);
    // Velora says this when no pool can fill the size.
    if (/no routes|not enough liquidity|ESTIMATED_LOSS_GREATER_THAN_MAX_IMPACT/i.test(msg)) {
      throw new HttpError(422, 'no_liquidity', 'Not enough liquidity on Base for this amount. Try a smaller one.');
    }
    throw new HttpError(502, 'router_unavailable', `Swap router said: ${msg}`);
  }
  return body;
}

function route(side: Side, token: Address, tokenDecimals: number, amountIn: bigint) {
  const [src, srcDecimals, dest, destDecimals] =
    side === 'buy'
      ? [BASE_USDC, USDC_DECIMALS, token, tokenDecimals]
      : [token, tokenDecimals, BASE_USDC, USDC_DECIMALS];
  const params = new URLSearchParams({
    srcToken: src,
    srcDecimals: String(srcDecimals),
    destToken: dest,
    destDecimals: String(destDecimals),
    amount: amountIn.toString(),
    side: 'SELL',
    network: String(NETWORK),
    version: '6.2',
  });
  return { src: src as Address, dest: dest as Address, params };
}

function summarize(side: Side, r: PriceRoute, slippageBps: number): Quote {
  const out = BigInt(r.destAmountAfterFee ?? r.destAmount);
  const srcUsd = Number(r.srcUSD);
  const destUsd = Number(r.destUSD);
  return {
    side,
    amountIn: r.srcAmount,
    amountOut: out.toString(),
    minOut: ((out * BigInt(10_000 - slippageBps)) / 10_000n).toString(),
    priceImpactPct: srcUsd > 0 && destUsd > 0 ? ((destUsd - srcUsd) / srcUsd) * 100 : null,
    gasUsd: r.gasCostUSD ? Number(r.gasCostUSD) : null,
    venues: [...new Set(r.bestRoute.flatMap((b) => b.swaps.flatMap((s) => s.swapExchanges.map((e) => e.exchange))))],
    slippageBps,
  };
}

export async function quoteSwap(opts: { side: Side; token: Address; tokenDecimals: number; amountIn: bigint; slippageBps: number }) {
  const { params } = route(opts.side, opts.token, opts.tokenDecimals, opts.amountIn);
  const { priceRoute } = await velora<{ priceRoute: PriceRoute }>(`/prices?${params}`);
  return { quote: summarize(opts.side, priceRoute, opts.slippageBps), priceRoute };
}

/**
 * The wallet calls for a swap: approve the router for exactly the amount, then swap.
 *
 * `beneficiary` is for swaps a contract makes on someone's behalf (Squad.fill, Allowance.buy / approve):
 * the contract is the one calling the router and the bought token must land on it, so it is the router's
 * user and receiver instead of `taker`. The caller then hands the contract `swapData` and lets it do the
 * approve itself; the `calls` are only for a wallet swapping directly.
 */
export async function buildSwap(opts: {
  side: Side;
  token: Address;
  tokenDecimals: number;
  amountIn: bigint;
  slippageBps: number;
  taker: Address;
  beneficiary?: Address;
}) {
  const { src, dest } = route(opts.side, opts.token, opts.tokenDecimals, opts.amountIn);
  const { quote, priceRoute } = await quoteSwap(opts);
  const tx = await velora<{ to: Address; data: Hex; value: string }>(`/transactions/${NETWORK}?ignoreChecks=true`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      srcToken: src,
      destToken: dest,
      srcAmount: priceRoute.srcAmount,
      priceRoute,
      userAddress: opts.beneficiary ?? opts.taker,
      slippage: opts.slippageBps,
    }),
  });
  if (tx.to?.toLowerCase() !== ROUTER || priceRoute.tokenTransferProxy?.toLowerCase() !== ROUTER || BigInt(tx.value ?? '0') !== 0n) {
    throw new HttpError(502, 'router_unavailable', 'The swap router answered with an unexpected contract. Nothing was sent.');
  }
  const approve: Call = {
    to: src,
    data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [priceRoute.tokenTransferProxy, opts.amountIn] }),
    value: '0',
  };
  const swap: Call = { to: tx.to, data: tx.data, value: tx.value ?? '0' };
  return { quote, calls: [approve, swap], router: tx.to, swapData: tx.data };
}
