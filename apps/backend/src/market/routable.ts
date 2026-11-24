/**
 * Which Coinbase stock tokens can be bought on Base right now, and how.
 *
 * OWNER: the "Buy on Base" workstream. A background scan, every 10 minutes: for every active stock with
 * tokens in existence (total supply > 0, or a pool DexScreener sees), take a live $25 USDC buy quote from
 * Velora and from KyberSwap. A token is routable when a quote comes back and the price per token it implies
 * is within 3% of Stokd's reference price (market/prices.ts); with no reference, only when both routers
 * quote and agree within 3%. Anything else is kept as "marked" with the reason, but not offered.
 *
 * Nothing here blocks a request on the scan: readers get the last finished scan from the shared cache, and
 * before the very first scan has finished, DexScreener's pools (the old answer) stand in for it.
 */
import { and, eq } from 'drizzle-orm';
import type { Address } from 'viem';

import { shared, warm } from '../cache.js';
import { db, schema } from '../db/client.js';
import { log as rootLog } from '../env.js';
import { dexMarkets, type DexMarket } from './dex.js';
import { nasdaqTicker, shareQuote } from './nasdaq.js';
import { referencePrice } from './prices.js';
import { tolerancePct } from './session.js';
import { impliedUsdPerToken, judgeRoute, type RouteVerdict, type Router } from './routeCheck.js';
import { quoteAll } from './swap.js';
import { MARKET_CHAIN_ID } from './sync.js';

const log = rootLog.child({ mod: 'routable' });

/** How a token is bought on Base. */
export type BaseRoute = {
  /**
   * Routers whose live $25 buy passed the price check in the last scan. Empty only before the first scan
   * has finished (the token is listed from its DexScreener pool until then).
   */
  via: Router[];
  /** What the quote was checked against: Stokd's reference price, or the two routers agreeing. */
  check: 'reference' | 'routers_agree' | 'pending';
  /** USD per token a $25 buy paid in the last scan (null before the first scan). */
  quotedUsdPerToken: number | null;
  checkedAt: string | null;
  /** The deepest USDC pool DexScreener sees, when there is one. Many routable tokens have none (Kyber's prop AMM). */
  pool: DexMarket | null;
};

/** A token with tokens in existence that was quoted but is not offered, and why. */
export type HeldRoute = { reason: Exclude<RouteVerdict, { ok: true }>['reason']; quoted: Router[]; checkedAt: string };

export type RouteScan = {
  at: string;
  routes: Record<string, BaseRoute>;
  held: Record<string, HeldRoute>;
  /** Per router, how many tokens it quoted within tolerance this scan. */
  counts: Record<Router, number>;
};

const SCAN_KEY = 'routes:base';
export const SCAN_EVERY_MS = 10 * 60_000;
/** A scan older than this (the scanner died) no longer counts; the DexScreener stand-in takes over. */
const SCAN_MAX_AGE_MS = 60 * 60_000;
const PROBE_USDC = 25_000_000n;
/** Pause between tokens, so a scan is a trickle (Velora is shared with people's trades too). */
const PACE_MS = 1_200;
/** A token whose routers both failed to answer (not "no route") keeps its last verdict this long. */
const CARRY_MS = 45 * 60_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** A source that never answers must not stall the whole scan. */
const within = <T>(ms: number, p: Promise<T>) =>
  Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error('timed out')), ms))]);

/** The last finished scan, or null. Never runs the scan itself (it takes minutes). */
async function lastScan(): Promise<RouteScan | null> {
  // TTL 0 when nothing is cached means "don't store the null": only the scanner ever writes this key.
  const scan = await shared<RouteScan | null>(SCAN_KEY, (v) => (v ? 24 * 3600 : 0), async () => null).catch(() => null);
  if (!scan || Date.now() - Date.parse(scan.at) > SCAN_MAX_AGE_MS) return null;
  return scan;
}

function fromPools(pools: Record<string, DexMarket>): Record<string, BaseRoute> {
  return Object.fromEntries(
    Object.entries(pools).map(([a, pool]) => [a, { via: [], check: 'pending', quotedUsdPerToken: null, checkedAt: null, pool } satisfies BaseRoute]),
  );
}

/** Lowercase token address -> its route on Base. A token missing here has no market on Base. */
export async function baseRoutes(): Promise<Record<string, BaseRoute>> {
  const scan = await lastScan();
  if (scan) return scan.routes;
  return fromPools(await dexMarkets().catch(() => ({})));
}

export async function baseRoute(address: string): Promise<BaseRoute | null> {
  return (await baseRoutes())[address.toLowerCase()] ?? null;
}

/** The whole last scan, held tokens included, for the status page and debugging. */
export const routeScan = lastScan;

type Row = { address: string; symbol: string; decimals: number; priceFeed: string | null; multiplier: number; totalSupply: string | null };

async function candidates(pools: Record<string, DexMarket>): Promise<Row[]> {
  const rows = await db
    .select({
      address: schema.stocks.address,
      symbol: schema.stocks.symbol,
      decimals: schema.stocks.decimals,
      priceFeed: schema.stocks.priceFeed,
      multiplier: schema.stocks.multiplier,
      totalSupply: schema.stocks.totalSupply,
    })
    .from(schema.stocks)
    .where(and(eq(schema.stocks.chainId, MARKET_CHAIN_ID), eq(schema.stocks.active, true)));
  // Zero supply means no token exists: no router can fill a buy, so they aren't asked.
  return rows.filter((r) => (r.totalSupply != null && Number(r.totalSupply) > 0) || pools[r.address.toLowerCase()]);
}

/**
 * Stokd's fair value for a token, for judging a router's price: referencePrice(), except that a price taken
 * from the token's own Base pool can't vouch for a route through that same pool (NVAXc's pool trades ~18x its
 * share price), so then the underlying share's last sale (Nasdaq) times the multiplier is used, or nothing.
 */
export async function independentReference(row: { address: string; symbol: string; priceFeed: string | null; multiplier: number }): Promise<number | null> {
  const ref = await within(10_000, referencePrice(row)).catch(() => null);
  if (ref && ref.source !== 'pool') return ref.usdPerToken > 0 ? ref.usdPerToken : null;
  const share = await within(6_000, shareQuote(nasdaqTicker(row.symbol), 5_000)).catch(() => null);
  return share && share.lastSale > 0 ? share.lastSale * (row.multiplier || 1) : null;
}

/** Quotes one token on both routers and judges it. Null when neither router answered at all (not even "no route"). */
async function probe(row: Row): Promise<{ verdict: RouteVerdict } | null> {
  const [result, reference] = await Promise.all([
    quoteAll({ side: 'buy', token: row.address as Address, tokenDecimals: row.decimals, amountIn: PROBE_USDC, slippageBps: 100, background: true }),
    independentReference(row),
  ]);
  const prices: Partial<Record<Router, number | null>> = {};
  for (const q of result.quotes) prices[q.router] = impliedUsdPerToken(q, row.decimals);
  const answered = Object.values(result.errors).every((e) => (e as { code?: string })?.code === 'no_liquidity');
  if (!result.quotes.length && !answered) return null;
  // Wider while US shares don't trade: the reference is then the last close, and tokens keep moving.
  return { verdict: judgeRoute(prices, reference, tolerancePct() / 100) };
}

let running = false;
let stopping = false;

/** One full pass. Takes a few minutes (paced); stores the result in the shared cache when done. */
export async function scanRoutes(): Promise<RouteScan | null> {
  if (running) return null;
  running = true;
  try {
    // Another instance scanned a moment ago: use that rather than doubling the load on the routers.
    const prev = await lastScan();
    if (prev && Date.now() - Date.parse(prev.at) < SCAN_EVERY_MS - 60_000) return prev;

    const pools = await dexMarkets().catch(() => ({}) as Record<string, DexMarket>);
    const rows = await candidates(pools);
    const at = new Date().toISOString();
    const scan: RouteScan = { at, routes: {}, held: {}, counts: { velora: 0, kyber: 0 } };
    for (const row of rows) {
      if (stopping) return null;
      const key = row.address.toLowerCase();
      const res = await within(120_000, probe(row)).catch((err) => {
        log.debug({ err: (err as Error).message, symbol: row.symbol }, 'route probe failed');
        return null;
      });
      if (!res) {
        // Routers unreachable for this token: keep what the last scan knew, for a while.
        const fresh = (t: string | null | undefined) => t && Date.now() - Date.parse(t) < CARRY_MS;
        if (prev?.routes[key] && fresh(prev.routes[key].checkedAt)) scan.routes[key] = { ...prev.routes[key], pool: pools[key] ?? null };
        else if (prev?.held[key] && fresh(prev.held[key].checkedAt)) scan.held[key] = prev.held[key];
      } else if (res.verdict.ok) {
        scan.routes[key] = { via: res.verdict.via, check: res.verdict.check, quotedUsdPerToken: res.verdict.usdPerToken, checkedAt: at, pool: pools[key] ?? null };
      } else if (res.verdict.reason !== 'no_quote') {
        scan.held[key] = { reason: res.verdict.reason, quoted: res.verdict.quoted, checkedAt: at };
      }
      await sleep(PACE_MS);
    }
    for (const r of Object.values(scan.routes)) for (const v of r.via) scan.counts[v]++;
    await warm(SCAN_KEY, 24 * 3600, async () => scan);
    log.info(
      { candidates: rows.length, routable: Object.keys(scan.routes).length, held: Object.keys(scan.held).length, ...scan.counts },
      'base route scan done',
    );
    return scan;
  } finally {
    running = false;
  }
}

/** Starts the scan now and every 10 minutes. Returns the stop function for shutdown. */
export function scheduleRouteScan() {
  const run = () => void scanRoutes().catch((err) => log.warn({ err }, 'base route scan failed'));
  run();
  const timer = setInterval(run, SCAN_EVERY_MS);
  timer.unref();
  return () => {
    stopping = true;
    clearInterval(timer);
  };
}
