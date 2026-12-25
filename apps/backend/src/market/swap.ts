/**
 * Buying and selling a tokenized stock on Base: a USDC <-> token swap routed by Velora (ParaSwap's public
 * API) or KyberSwap (its keyless aggregator API), whichever gives more. Neither needs a key. We never hold
 * funds or sign: this only works out the quote and the calls the person's own wallet then sends.
 *
 * Swaps a contract makes for someone (Squad.fill, Allowance.buy) stay on Velora: those contracts pin
 * Velora's router as an immutable (contracts/src/SwapBase.sol), so Kyber calldata would never run there.
 */
import { encodeFunctionData, erc20Abi, type Address, type Hex } from 'viem';

import { log as rootLog } from '../env.js';
import { HttpError } from '../http.js';
import { BASE_USDC } from './dex.js';
import { backoff } from './fetch.js';
import {
  checkKyberBuild,
  KYBER_API,
  KYBER_CLIENT_ID,
  KyberError,
  kyberGasUsd,
  kyberRouter,
  kyberVenues,
  parseKyberRoutes,
  type KyberBuild,
  type KyberRouteSummary,
} from './kyber.js';
import type { Router } from './routeCheck.js';
import { checkVeloraBuild, VELORA_ROUTER } from './velora.js';

export type { Router } from './routeCheck.js';

const log = rootLog.child({ mod: 'swap' });

const API = 'https://api.paraswap.io';
const NETWORK = 8453;
/**
 * Velora (ParaSwap) Augustus V6.2 on Base: the only contract a Velora swap may approve or call. The apps check
 * the same address before signing (swapGuard); checking here too covers the paths with no wallet-side guard
 * (a contract swapping for someone: Squad.fill, Allowance.buy) and means a wrong answer from the router API
 * is refused before it ever reaches a wallet. A new router version must be changed here on purpose.
 * KyberSwap's router is pinned the same way in kyber.ts (KYBER_ROUTER).
 */
const ROUTER = VELORA_ROUTER;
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
  /** Which aggregator found this price and builds the swap. */
  router: Router;
  /** US shares aren't trading: the price was checked against the last close (up to 6% allowed, not 3%). */
  marketClosed?: boolean;
  /** Buys only: Stokd isn't taking buys over a weekend or holiday (market/session.ts), and when it opens again. */
  buyingPaused?: boolean;
  buyingResumesAt?: string | null;
};

type SwapOpts = { side: Side; token: Address; tokenDecimals: number; amountIn: bigint; slippageBps: number };

function pair(side: Side, token: Address) {
  return side === 'buy' ? { src: BASE_USDC as Address, dest: token } : { src: token, dest: BASE_USDC as Address };
}

const noLiquidity = () => new HttpError(422, 'no_liquidity', 'Not enough liquidity on Base for this amount. Try a smaller one.');
const unavailable = (msg = 'The swap router did not answer. Try again.') => new HttpError(502, 'router_unavailable', msg);

// ---------------------------------------------------------------- Velora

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
      if (!idempotent || attempt === 1) throw unavailable();
      continue;
    }
    if (!(idempotent && (res.status === 429 || res.status >= 500))) break;
  }
  if (!res) throw unavailable();
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    const msg = String(body.error ?? res.status);
    // Velora says this when no pool can fill the size.
    if (/no routes|not enough liquidity|ESTIMATED_LOSS_GREATER_THAN_MAX_IMPACT|token not found|UnsupportedToken/i.test(msg)) throw noLiquidity();
    throw unavailable(`Swap router said: ${msg}`);
  }
  return body;
}

function veloraParams(o: SwapOpts) {
  const { src, dest } = pair(o.side, o.token);
  const [srcDecimals, destDecimals] = o.side === 'buy' ? [USDC_DECIMALS, o.tokenDecimals] : [o.tokenDecimals, USDC_DECIMALS];
  return new URLSearchParams({
    srcToken: src,
    srcDecimals: String(srcDecimals),
    destToken: dest,
    destDecimals: String(destDecimals),
    amount: o.amountIn.toString(),
    side: 'SELL',
    network: String(NETWORK),
    version: '6.2',
  });
}

function summarizeVelora(side: Side, r: PriceRoute, slippageBps: number): Quote {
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
    router: 'velora',
  };
}

async function quoteVelora(o: SwapOpts) {
  const { priceRoute } = await velora<{ priceRoute: PriceRoute }>(`/prices?${veloraParams(o)}`);
  return { quote: summarizeVelora(o.side, priceRoute, o.slippageBps), priceRoute };
}

async function buildVelora(o: SwapOpts & { user: Address }) {
  const { src, dest } = pair(o.side, o.token);
  const { quote, priceRoute } = await quoteVelora(o);
  const tx = await velora<{ to: Address; data: Hex; value: string }>(`/transactions/${NETWORK}?ignoreChecks=true`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ srcToken: src, destToken: dest, srcAmount: priceRoute.srcAmount, priceRoute, userAddress: o.user, slippage: o.slippageBps }),
  });
  if (tx.to?.toLowerCase() !== ROUTER || priceRoute.tokenTransferProxy?.toLowerCase() !== ROUTER || BigInt(tx.value ?? '0') !== 0n) {
    throw unavailable('The swap router answered with an unexpected contract. Nothing was sent.');
  }
  // The calldata itself: these tokens, this amount, paid to `user`, and no looser than the quote (1 bp of grace
  // for Velora rounding its minimum differently).
  const out = BigInt(priceRoute.destAmountAfterFee ?? priceRoute.destAmount);
  let checked;
  try {
    checked = checkVeloraBuild(tx.data, {
      srcToken: src,
      dstToken: dest,
      amountIn: o.amountIn,
      receiver: o.user,
      minOut: (out * BigInt(10_000 - o.slippageBps - 1)) / 10_000n,
    });
  } catch (err) {
    log.error({ err: (err as Error).message }, 'Velora build failed the safety check');
    throw unavailable('The swap router answered with something unexpected. Nothing was sent.');
  }
  // Exactly what the router will enforce, so the apps' guard and a signed floor compare like with like.
  return { quote: { ...quote, minOut: checked.minOut.toString() }, spender: priceRoute.tokenTransferProxy, to: tx.to, data: tx.data };
}

// ---------------------------------------------------------------- KyberSwap

/**
 * Kyber's keyless endpoint allows 10 calls per 10 seconds (its x-ratelimit-limit header says "10, 10").
 * Every Kyber call from this process takes a slot here first, so the background scan and people's quotes
 * share that budget without tripping it; 2 slots are kept back from the scan for people.
 */
const KYBER_WINDOW_MS = 10_000;
const KYBER_PER_WINDOW = 8;
const KYBER_SCAN_SHARE = 6;
const sent: number[] = [];
let coolUntil = 0;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function kyberSlot(waitMs: number, background: boolean) {
  const giveUp = Date.now() + waitMs;
  for (;;) {
    const now = Date.now();
    while (sent.length && sent[0]! <= now - KYBER_WINDOW_MS) sent.shift();
    const cap = background ? KYBER_SCAN_SHARE : KYBER_PER_WINDOW;
    const freeAt = now < coolUntil ? coolUntil : sent.length < cap ? now : sent[sent.length - cap]! + KYBER_WINDOW_MS;
    if (freeAt <= now) {
      sent.push(now);
      return;
    }
    if (freeAt > giveUp) throw new KyberError('rate_limited', 'KyberSwap is busy');
    await sleep(freeAt - now + 5);
  }
}

/** Seconds Kyber asks us to wait after a 429, capped so a bad header can't stall us. */
function coolDown(res: Response) {
  const asked = Number(res.headers.get('retry-after') ?? res.headers.get('x-ratelimit-reset-after'));
  coolUntil = Date.now() + Math.min(Number.isFinite(asked) && asked > 0 ? asked * 1000 : 10_000, 30_000);
  log.warn({ coolForMs: coolUntil - Date.now() }, 'KyberSwap rate limit hit; backing off');
}

async function kyberFetch(path: string, init: RequestInit | undefined, opts: { waitMs: number; background: boolean }) {
  await kyberSlot(opts.waitMs, opts.background);
  try {
    const res = await fetch(`${KYBER_API}${path}`, {
      ...init,
      headers: { 'x-client-id': KYBER_CLIENT_ID, accept: 'application/json', ...(init?.headers ?? {}) },
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 429) coolDown(res);
    return { status: res.status, body: (await res.json().catch(() => null)) as unknown };
  } catch {
    throw new KyberError('unavailable', 'KyberSwap did not answer');
  }
}

/**
 * Recent routes, briefly: a person typing an amount, the quote then the swap, and the scan all ask for the
 * same route within seconds. Per process and bounded; a route is only reused while it's this fresh.
 */
const ROUTE_FRESH_MS = 10_000;
const routeCache = new Map<string, { at: number; rs: KyberRouteSummary }>();

async function kyberRoute(o: SwapOpts, opts: { waitMs: number; background: boolean; maxAgeMs?: number }) {
  const { src, dest } = pair(o.side, o.token);
  const key = `${src}:${dest}:${o.amountIn}`.toLowerCase();
  const hit = routeCache.get(key);
  if (hit && Date.now() - hit.at < (opts.maxAgeMs ?? ROUTE_FRESH_MS)) return hit.rs;
  const params = new URLSearchParams({ tokenIn: src, tokenOut: dest, amountIn: o.amountIn.toString() });
  const { status, body } = await kyberFetch(`/routes?${params}`, undefined, opts);
  const rs = parseKyberRoutes(status, body, { tokenIn: src, tokenOut: dest, amountIn: o.amountIn });
  routeCache.delete(key);
  routeCache.set(key, { at: Date.now(), rs });
  if (routeCache.size > 500) routeCache.delete(routeCache.keys().next().value!);
  return rs;
}

function summarizeKyber(side: Side, rs: KyberRouteSummary, slippageBps: number): Quote {
  const out = BigInt(rs.amountOut);
  return {
    side,
    amountIn: rs.amountIn,
    amountOut: out.toString(),
    minOut: ((out * BigInt(10_000 - slippageBps)) / 10_000n).toString(),
    // Kyber's USD values for stock tokens are unreliable; trade.ts fills this in against Stokd's reference.
    priceImpactPct: null,
    gasUsd: kyberGasUsd(rs),
    venues: kyberVenues(rs),
    slippageBps,
    router: 'kyber',
  };
}

const fromKyber = (err: unknown): never => {
  if (err instanceof KyberError) {
    if (err.kind === 'no_route') throw noLiquidity();
    if (err.kind === 'rate_limited') throw new HttpError(503, 'router_busy', 'The swap router is busy. Try again in a few seconds.');
    throw unavailable(err.kind === 'bad_answer' ? 'The swap router answered with something unexpected. Nothing was sent.' : undefined);
  }
  throw err;
};

async function quoteKyber(o: SwapOpts, opts: { waitMs: number; background: boolean }) {
  const rs = await kyberRoute(o, opts).catch(fromKyber);
  return { quote: summarizeKyber(o.side, rs, o.slippageBps), routeSummary: rs };
}

async function buildKyber(o: SwapOpts & { user: Address }) {
  const { src, dest } = pair(o.side, o.token);
  const rs = await kyberRoute(o, { waitMs: 3_000, background: false }).catch(fromKyber);
  const { status, body } = await kyberFetch(
    '/route/build',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ routeSummary: rs, sender: o.user, recipient: o.user, slippageTolerance: o.slippageBps, source: KYBER_CLIENT_ID }),
    },
    { waitMs: 3_000, background: false },
  ).catch(fromKyber);
  const b = (body ?? {}) as { code?: number; message?: string; data?: KyberBuild };
  if (status === 429) fromKyber(new KyberError('rate_limited', 'busy'));
  if (status !== 200 || b.code !== 0 || !b.data) {
    log.warn({ status, code: b.code, message: b.message }, 'KyberSwap build refused');
    // Usually the route moved between quote and build: drop it so the next try asks again.
    routeCache.delete(`${src}:${dest}:${o.amountIn}`.toLowerCase());
    throw unavailable('The price moved. Try again.');
  }
  let checked;
  try {
    checked = checkKyberBuild(b.data, { srcToken: src, dstToken: dest, amountIn: o.amountIn, receiver: o.user, slippageBps: o.slippageBps });
  } catch (err) {
    log.error({ err: (err as Error).message }, 'KyberSwap build failed the safety check');
    throw unavailable('The swap router answered with something unexpected. Nothing was sent.');
  }
  const quote: Quote = {
    ...summarizeKyber(o.side, rs, o.slippageBps),
    amountOut: checked.amountOut.toString(),
    // Exactly what the router will enforce, so the apps' guard compares like with like.
    minOut: checked.minOut.toString(),
  };
  return { quote, spender: kyberRouter, to: kyberRouter, data: b.data.data };
}

// ---------------------------------------------------------------- both

const ALL: Router[] = ['velora', 'kyber'];

/** The first error worth showing: "no liquidity" says more than "router down", which says more than "busy". */
function bestError(errors: unknown[]): unknown {
  const rank = (e: unknown) => (e instanceof HttpError ? (e.code === 'no_liquidity' ? 0 : e.code === 'router_unavailable' ? 1 : 2) : 3);
  return [...errors].sort((a, b) => rank(a) - rank(b))[0];
}

/**
 * Quotes from each router asked (both by default) at once, the one giving the most out first. Throws only
 * when none quotes. `background` is the route scan: it waits its turn for Kyber's rate limit instead of
 * failing, and leaves headroom for people's quotes.
 */
export async function quoteAll(o: SwapOpts & { routers?: Router[]; background?: boolean }) {
  const routers = o.routers?.length ? o.routers : ALL;
  const kyberOpts = { waitMs: o.background ? 60_000 : 3_000, background: !!o.background };
  const settled = await Promise.allSettled(
    routers.map((r) => (r === 'velora' ? quoteVelora(o).then((x) => x.quote) : quoteKyber(o, kyberOpts).then((x) => x.quote))),
  );
  const quotes = settled.flatMap((s) => (s.status === 'fulfilled' ? [s.value] : []));
  const errors = Object.fromEntries(
    settled.flatMap((s, i) => (s.status === 'rejected' ? [[routers[i]!, s.reason as unknown]] : [])),
  ) as Partial<Record<Router, unknown>>;
  quotes.sort((a, b) => (BigInt(b.amountOut) > BigInt(a.amountOut) ? 1 : BigInt(b.amountOut) < BigInt(a.amountOut) ? -1 : 0));
  return { quotes, errors };
}

/** The best quote across `routers` (both by default). */
export async function quoteSwap(o: SwapOpts & { routers?: Router[] }) {
  const { quotes, errors } = await quoteAll(o);
  if (!quotes.length) throw bestError(Object.values(errors));
  return { quote: quotes[0]! };
}

/**
 * The wallet calls for a swap: approve the chosen router for exactly the amount, then swap.
 *
 * `beneficiary` is for swaps a contract makes on someone's behalf (Squad.fill, Allowance.buy / approve):
 * the contract is the one calling the router and the bought token must land on it, so it is the router's
 * user and receiver instead of `taker`. The caller then hands the contract `swapData` and lets it do the
 * approve itself; the `calls` are only for a wallet swapping directly. Those contracts only call Velora.
 */
export async function buildSwap(opts: SwapOpts & { taker: Address; beneficiary?: Address; routers?: Router[] }) {
  const user = opts.beneficiary ?? opts.taker;
  const routers = opts.beneficiary ? (['velora'] as Router[]) : opts.routers?.length ? opts.routers : ALL;
  // Price both, build with the better one; if that build fails, the other router gets one go.
  const { quotes, errors } = await quoteAll({ ...opts, routers });
  if (!quotes.length) throw bestError(Object.values(errors));
  let lastErr: unknown;
  for (const q of quotes) {
    try {
      const built = q.router === 'kyber' ? await buildKyber({ ...opts, user }) : await buildVelora({ ...opts, user });
      const { src } = pair(opts.side, opts.token);
      const approve: Call = {
        to: src,
        data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [built.spender, opts.amountIn] }),
        value: '0',
      };
      const swap: Call = { to: built.to, data: built.data, value: '0' };
      return { quote: built.quote, calls: [approve, swap], router: built.to, swapData: built.data };
    } catch (err) {
      lastErr = err;
      log.warn({ router: q.router, err: (err as Error).message }, 'swap build failed');
    }
  }
  throw lastErr;
}
