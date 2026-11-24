/**
 * 1:1 backed tokens from other issuers, for stocks Coinbase hasn't issued or that have no market on Base.
 *
 * Three sources, each another issuer's token on Solana, always paid in USDC on Base:
 *   ondo      Ondo Stocks ("ADBEon"), priced by market makers through Jupiter's RFQ (JupiterZ). Two signatures:
 *             the Base payment (Relay bridges USDC to the person's own Solana address), then a Jupiter order
 *             their Solana key signs (ondo.ts). Trades 24/5 only.
 *   backpack  Backpack Securities tokens, bought through Relay in one Base signature. 24/7.
 *   xstocks   liquid Backed xStocks, through Relay in one Base signature (xstocks/index.ts).
 *
 * Mints come only from the issuers' own lists (catalog.ts). A background scan takes a real $25 quote for every
 * one that matches a Coinbase stock with no market on Base and keeps those whose all-in cost against Stokd's
 * reference price is at most 3% (reference.ts). Requests only ever read the scan's stored answer.
 */
import { shared, warm } from '../cache.js';
import { log as rootLog } from '../env.js';
import type { PriceSource } from '../market/prices.js';
import { baseRoutes } from '../market/routable.js';
import { BASE_USDC } from '../market/dex.js';
import { MARKET_CHAIN_ID } from '../market/sync.js';
import {
  jupiter,
  listXStocks,
  maxCostPct,
  QUOTE_ONLY_EVM,
  QUOTE_ONLY_SOL,
  relayQuote,
  relayQuoteFor,
  SOLANA_CHAIN_ID,
  summary,
  ticker,
  type XStock,
} from '../xstocks/index.js';
import { backpackCandidates, ondoCandidates, type Candidate } from './catalog.js';
import { nextOpen, ondoSession, type Session } from './hours.js';
import { jupiterOrder, JupiterError, SOLANA_USDC } from './jupiter.js';
import { coinbaseRows, costPct, fairValue, plainTicker, plausible, rowFor, shareReference, sharesPerToken } from './reference.js';

const log = rootLog.child({ mod: 'equivalents' });

export type Issuer = 'ondo' | 'backpack' | 'xstocks';

export const ISSUER_NAME: Record<Issuer, string> = { ondo: 'Ondo', backpack: 'Backpack', xstocks: 'xStocks' };

export type Equivalent = {
  issuer: Issuer;
  chain: 'solana';
  /** Solana mint of the equivalent token. */
  mint: string;
  /** Its own symbol, e.g. ADBEon, NKE, KOx. Shown as is: it is a different issuer's token. */
  symbol: string;
  name: string;
  decimals: number;
  logo: string | null;
  /** ISIN of the underlying share, when the issuer publishes it. */
  isin: string | null;
  /** The underlying ticker (ADBE). */
  ticker: string;
  /** relay: one Base signature. ondo: Base signature, then a Solana signature (Jupiter). */
  route: 'relay' | 'ondo';
  /** All-in cost of a $25 buy in the last check, percent. */
  costPct: number | null;
  liquidityUsd: number | null;
  /** USD price of one equivalent token, from the venue it's bought on. */
  price: number | null;
  change24hPct: number | null;
  // ---- appended by the Equivalents workstream
  /** "Ondo", "Backpack", "xStocks": whose token this is, for the label. */
  issuerName: string;
  /** Signatures a buy takes: 1 (Base) or 2 (Base, then Solana). */
  signatures: 1 | 2;
  /** When the issuer's token trades: 24/5 for Ondo, else around the clock. */
  hours: '24/5' | '24/7';
  /** Can it be bought right now (Ondo: inside its trading hours and Jupiter quoting). */
  tradingOpen: boolean;
  /** When it next opens, ISO, while closed by the timetable; null when open or unknown. */
  opensAt: string | null;
  /** Underlying shares one token stands for (dividends reinvested); 1 when the mint has no multiplier. */
  sharesPerToken: number | null;
  /** What costPct was measured against: Stokd's reference price for the share, or the venue's own price. */
  referenceSource: PriceSource | 'relay' | null;
  /** When the cost was last checked. */
  checkedAt: string | null;
};

// ---------------------------------------------------------------- Ondo market state

const MARKET_KEY = 'equiv:ondo:market:v1';
type Probe = { okAt: string | null; closedAt: string | null };

export type OndoMarket = { open: boolean; session: Session; opensAt: string | null; source: 'schedule' | 'jupiter'; checkedAt: string | null };

/** Kept a day: the loader below only stands in before the first answer, and must never overwrite a real one. */
const MARKET_TTL = 24 * 3600;

async function probe(): Promise<Probe> {
  return shared(MARKET_KEY, MARKET_TTL, async () => ({ okAt: null, closedAt: null }));
}

/**
 * Whether Ondo can be bought now: the timetable first (no call outside it), then Jupiter's latest answer, since
 * Ondo also pauses trading inside the timetable. A "closed" from Jupiter in the last 10 minutes wins over an
 * older "ok".
 */
export async function ondoMarket(now = new Date()): Promise<OndoMarket> {
  const session = ondoSession(now);
  if (session === 'closed') return { open: false, session, opensAt: nextOpen(now)?.toISOString() ?? null, source: 'schedule', checkedAt: null };
  const p = await probe().catch(() => ({ okAt: null, closedAt: null }) as Probe);
  const closed = p.closedAt ? Date.parse(p.closedAt) : 0;
  const ok = p.okAt ? Date.parse(p.okAt) : 0;
  const paused = closed > ok && now.getTime() - closed < 10 * 60_000;
  return { open: !paused, session: paused ? 'closed' : session, opensAt: null, source: paused ? 'jupiter' : 'schedule', checkedAt: p.closedAt && paused ? p.closedAt : p.okAt };
}

/** Records what Jupiter just said about Ondo trading (from a probe, a scan or a real order). */
export async function noteOndoMarket(open: boolean) {
  const p = await probe().catch(() => ({ okAt: null, closedAt: null }) as Probe);
  const at = new Date().toISOString();
  await warm(MARKET_KEY, MARKET_TTL, async () => (open ? { ...p, okAt: at } : { ...p, closedAt: at }));
}

/** One cheap price-only order for a passing Ondo token, to see whether Jupiter is quoting right now. */
async function probeOndo() {
  if (ondoSession(new Date()) === 'closed') return;
  const scan = await scanned();
  const mint = Object.values(scan.results).find((r) => r.issuer === 'ondo')?.mint ?? '123mYEnRLM2LLYsJW3K6oyYh8uP1fngj732iG638ondo'; // AAPLon
  try {
    await jupiterOrder({ inputMint: SOLANA_USDC, outputMint: mint, amount: '25000000', lite: true });
    await noteOndoMarket(true);
  } catch (err) {
    if (err instanceof JupiterError && err.closed) await noteOndoMarket(false);
  }
}

// ---------------------------------------------------------------- price check

type Checked = {
  issuer: 'ondo' | 'backpack';
  mint: string;
  costPct: number;
  referenceSource: PriceSource | 'relay';
  checkedAt: string;
  sharesPerToken: number | null;
  /** Ondo outside its timetable: when Jupiter last gave this token a real quote that passed. */
  offHoursAt?: string;
};

/** An off-hours quote counts for this long: a token's market maker can stop quoting at any time on a weekend. */
const OFF_HOURS_FRESH_MS = 20 * 60_000;
const offHoursOpen = (r: { offHoursAt?: string } | undefined, now = Date.now()) => !!r?.offHoursAt && now - Date.parse(r.offHoursAt) < OFF_HOURS_FRESH_MS;

/** Is this Ondo token offered off-hours right now (a fresh passing quote in the last scan or refresh)? */
export async function ondoOpenOffHours(mint: string): Promise<boolean> {
  return offHoursOpen((await scanned()).results[mint]);
}
type Scan = { at: string | null; results: Record<string, Checked> };
const SCAN_KEY = 'equiv:scan:v1';
/**
 * Read with a day's freshness so a stale read never asks the stand-in loader (which only knows "nothing yet")
 * to replace a real answer; the hourly scan rewrites it long before then.
 */
const SCAN_TTL = 24 * 3600;
const EMPTY: Scan = { at: null, results: {} };

let scanning: Promise<Scan> | null = null;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The last finished scan. Never waits for one: before the first has finished, there are no Ondo or Backpack equivalents. */
function scanned(): Promise<Scan> {
  return shared(SCAN_KEY, SCAN_TTL, async () => EMPTY).catch(() => EMPTY);
}

/** The pairs to check: Coinbase stocks with no market on Base, and each issuer token for the same share. */
async function targets() {
  const [rows, routes, ondo, backpack] = await Promise.all([coinbaseRows(), baseRoutes().catch(() => ({}) as Record<string, unknown>), ondoCandidates(), backpackCandidates()]);
  const open = rows.filter((r) => !routes[r.address.toLowerCase()]);
  const out: { c: Candidate; row: (typeof rows)[number] }[] = [];
  for (const c of [...ondo, ...backpack]) {
    const row = rowFor(open, c);
    if (row) out.push({ c, row });
  }
  return out;
}

/**
 * A real $25 buy for every target. Ondo: Relay's Base-to-Solana USDC bridge (one quote, shared), then a
 * Jupiter order for what arrives. Backpack: a Relay quote straight into the token. Each is valued as tokens x
 * shares per token x Stokd's price of the share (venue price where Stokd has none) and kept within maxCostPct().
 * Outside Ondo's timetable each token is still asked: some trade off-hours (Jupiter quoted AAPLon on a Sunday
 * evening while ADBEon was "outside of market hours"). One that quotes and passes is offered (offHoursAt); one
 * that doesn't keeps its last answer, shown closed.
 */
/** Closed answers in a row, with nothing open yet, before the scan decides all of Ondo is shut. */
const CLOSED_TO_STOP = 5;

export function scanEquivalents(): Promise<Scan> {
  scanning ??= (async () => {
    const before = await scanned();
    const list = await targets();
    const mints = list.map((t) => t.c.mint);
    const [spt, venue] = await Promise.all([sharesPerToken(mints), jupiter(mints, 2500)]);
    const results: Record<string, Checked> = {};
    const at = () => new Date().toISOString();

    const judge = async (t: (typeof list)[number], rawOut: string) => {
      const share = await shareReference(t.row);
      const s = spt[t.c.mint];
      // Ondo's tokens trade only by RFQ, so Jupiter's listed price for them can be stale: only Stokd's reference.
      const venuePrice = t.c.issuer === 'ondo' ? null : (venue.get(t.c.mint)?.usdPrice ?? null);
      const v = fairValue({ rawOut, decimals: t.c.decimals, sharesPerToken: s ?? 1, share, venueUsdPerShare: venuePrice });
      // No multiplier read and no reference: the token can't be valued honestly, so it isn't offered.
      if (!v || (s == null && !share)) return null;
      const cost = costPct(25, v.usd);
      return plausible(cost) ? { cost, source: v.source, s: s ?? null } : null;
    };

    // Ondo, inside its hours only.
    const ondo = list.filter((t) => t.c.issuer === 'ondo');
    const offHours = ondoSession(new Date()) === 'closed';
    let ondoClosed = false;
    let closedInARow = 0;
    let bridged: string | null = null;
    if (ondo.length) {
      bridged = await relayQuoteFor({
        user: QUOTE_ONLY_EVM,
        recipient: QUOTE_ONLY_SOL,
        originChainId: MARKET_CHAIN_ID,
        destinationChainId: SOLANA_CHAIN_ID,
        originCurrency: BASE_USDC,
        destinationCurrency: SOLANA_USDC,
        amount: '25000000',
      })
        .then((q) => summary(q).amountOut)
        .catch((err) => {
          log.warn({ err }, 'equivalents: no Base-to-Solana USDC quote, Ondo prices kept from the last scan');
          return null;
        });
    }
    for (const t of ondo) {
      // The last answer, never marked open off-hours (only a fresh quote does that).
      const keep = () => {
        const b = before.results[t.c.mint];
        if (b) results[t.c.mint] = { ...b, offHoursAt: undefined };
      };
      if (ondoClosed || !bridged) {
        keep();
        continue;
      }
      try {
        const o = await jupiterOrder({ inputMint: SOLANA_USDC, outputMint: t.c.mint, amount: bridged, lite: true });
        closedInARow = 0;
        const j = await judge(t, o.outAmount);
        if (j && j.cost <= maxCostPct()) {
          results[t.c.mint] = { issuer: 'ondo', mint: t.c.mint, costPct: j.cost, referenceSource: j.source, checkedAt: at(), sharesPerToken: j.s, ...(offHours ? { offHoursAt: at() } : {}) };
        } else if (offHours) keep();
        if (!offHours) await noteOndoMarket(true);
      } catch (err) {
        if (err instanceof JupiterError && err.closed) {
          // Closed for everyone, or just this token: keep the last answer. Inside the timetable, stop asking if
          // it's everyone; off-hours most tokens are closed and a few aren't, so every one is asked.
          keep();
          // One paused token says nothing about the rest: only several closed answers in a row, with no token
          // open yet this scan, mean the whole platform is shut.
          closedInARow++;
          if (!offHours && closedInARow >= CLOSED_TO_STOP && !Object.values(results).some((r) => r.issuer === 'ondo' && r.checkedAt > (before.at ?? ''))) {
            ondoClosed = true;
            await noteOndoMarket(false);
          }
        }
      }
      await pause(2200); // Jupiter's keyless limit is 0.5 requests a second
    }

    // Backpack, any time.
    for (const t of list.filter((x) => x.c.issuer === 'backpack')) {
      const q = await relayQuote(QUOTE_ONLY_EVM, QUOTE_ONLY_SOL, t.c.mint, '25000000').then(summary, () => null);
      if (q) {
        const j = await judge(t, q.amountOut);
        // Relay's own valuation only when the share can't be valued at all.
        const cost = j?.cost ?? (q.costPct != null && plausible(q.costPct) ? q.costPct : null);
        if (cost != null && cost <= maxCostPct()) {
          results[t.c.mint] = { issuer: 'backpack', mint: t.c.mint, costPct: cost, referenceSource: j?.source ?? 'relay', checkedAt: at(), sharesPerToken: j?.s ?? null };
        }
      }
      await pause(800);
    }

    const scan: Scan = { at: at(), results };
    await warm(SCAN_KEY, SCAN_TTL, async () => scan);
    const count = (i: string) => Object.values(results).filter((r) => r.issuer === i).length;
    log.info({ targets: list.length, ondo: count('ondo'), backpack: count('backpack'), ondoClosed }, 'equivalents price check done');
    return scan;
  })().finally(() => {
    scanning = null;
  });
  return scanning;
}

/**
 * Off-hours only, every 10 minutes: re-asks Jupiter about the Ondo tokens that were open at the last check, so
 * a token whose market maker stopped quoting is shown closed within minutes, not at the next hourly scan.
 */
export async function refreshOffHours(): Promise<number> {
  if (scanning || ondoSession(new Date()) !== 'closed') return 0;
  const before = await scanned();
  const open = Object.values(before.results).filter((r) => r.issuer === 'ondo' && r.offHoursAt);
  if (!open.length) return 0;
  const list = (await targets()).filter((t) => open.some((r) => r.mint === t.c.mint));
  const bridged = await relayQuoteFor({
    user: QUOTE_ONLY_EVM,
    recipient: QUOTE_ONLY_SOL,
    originChainId: MARKET_CHAIN_ID,
    destinationChainId: SOLANA_CHAIN_ID,
    originCurrency: BASE_USDC,
    destinationCurrency: SOLANA_USDC,
    amount: '25000000',
  })
    .then((q) => summary(q).amountOut)
    .catch(() => null);
  const spt = await sharesPerToken(list.map((t) => t.c.mint));
  const updated: Record<string, Checked> = {};
  for (const t of list) {
    const prev = before.results[t.c.mint]!;
    let next: Checked = { ...prev, offHoursAt: undefined };
    if (bridged) {
      try {
        const o = await jupiterOrder({ inputMint: SOLANA_USDC, outputMint: t.c.mint, amount: bridged, lite: true });
        const s = spt[t.c.mint];
        const share = await shareReference(t.row);
        const v = fairValue({ rawOut: o.outAmount, decimals: t.c.decimals, sharesPerToken: s ?? 1, share, venueUsdPerShare: null });
        const cost = v && (s != null || share) ? costPct(25, v.usd) : null;
        if (cost != null && plausible(cost) && cost <= maxCostPct()) {
          const at = new Date().toISOString();
          next = { ...prev, costPct: cost, referenceSource: v!.source, checkedAt: at, sharesPerToken: s ?? null, offHoursAt: at };
        }
      } catch {
        // Closed, or no answer: shown closed until a quote passes again.
      }
    }
    updated[t.c.mint] = next;
    await pause(2200);
  }
  // A full scan that started meanwhile has the newer answer.
  if (scanning) return 0;
  const latest = await scanned();
  await warm(SCAN_KEY, SCAN_TTL, async () => ({ ...latest, results: { ...latest.results, ...updated } }));
  return Object.values(updated).filter((r) => r.offHoursAt).length;
}

// ---------------------------------------------------------------- the list

const within = <T>(p: Promise<T>, ms: number, fallback: T) =>
  Promise.race([p.catch(() => fallback), new Promise<T>((r) => setTimeout(() => r(fallback), ms).unref())]);

const fromXStock = (x: XStock): Equivalent => ({
  issuer: 'xstocks',
  chain: 'solana',
  mint: x.mint,
  symbol: `${x.symbol}x`,
  name: x.name,
  decimals: x.decimals,
  logo: x.logo,
  isin: x.isin,
  ticker: ticker(x.symbol),
  route: 'relay',
  costPct: x.costPct,
  liquidityUsd: x.liquidityUsd,
  price: x.price,
  change24hPct: x.change24hPct,
  issuerName: ISSUER_NAME.xstocks,
  signatures: 1,
  hours: '24/7',
  tradingOpen: true,
  opensAt: null,
  sharesPerToken: null,
  referenceSource: null,
  checkedAt: null,
});

/** Live price, move and depth for the passing Ondo and Backpack tokens: one request, every minute. */
function livePrices(mints: string[]) {
  return shared(`equiv:prices:${mints.length}:${mints[0] ?? ''}`, 60, async () => {
    const market = await jupiter(mints);
    return Object.fromEntries([...market.values()].map((m) => [m.id, { price: m.usdPrice ?? null, change: m.stats24h?.priceChange ?? null, liquidity: m.liquidity ?? null }])) as Record<
      string,
      { price: number | null; change: number | null; liquidity: number | null }
    >;
  });
}

/** Every equivalent that passed its last price check, every issuer, with no choice made between them. */
export async function allEquivalents(): Promise<Equivalent[]> {
  const [xs, scan, ondo, backpack, market] = await Promise.all([
    within(listXStocks(), 3000, [] as XStock[]),
    scanned(),
    within(ondoCandidates(), 3000, [] as Candidate[]),
    within(backpackCandidates(), 3000, [] as Candidate[]),
    ondoMarket(),
  ]);
  const byMint = new Map([...ondo, ...backpack].map((c) => [c.mint, c]));
  const passing = Object.values(scan.results).filter((r) => byMint.has(r.mint));
  const mints = passing.map((p) => p.mint).sort();
  const prices = mints.length ? await within(livePrices(mints), 3000, {} as Awaited<ReturnType<typeof livePrices>>) : {};
  const others = passing.map((r): Equivalent => {
    const c = byMint.get(r.mint)!;
    const p = prices[r.mint];
    const isOndo = c.issuer === 'ondo';
    return {
      issuer: c.issuer,
      chain: 'solana',
      mint: c.mint,
      symbol: c.symbol,
      name: c.name,
      decimals: c.decimals,
      logo: c.logo,
      isin: c.isin,
      ticker: c.ticker,
      route: isOndo ? 'ondo' : 'relay',
      costPct: r.costPct,
      liquidityUsd: p?.liquidity != null ? Math.round(p.liquidity) : null,
      price: p?.price ?? null,
      change24hPct: p?.change ?? null,
      issuerName: ISSUER_NAME[c.issuer],
      signatures: isOndo ? 2 : 1,
      hours: isOndo ? '24/5' : '24/7',
      tradingOpen: isOndo ? market.open || offHoursOpen(r) : true,
      opensAt: isOndo && !offHoursOpen(r) ? market.opensAt : null,
      sharesPerToken: r.sharesPerToken,
      referenceSource: r.referenceSource,
      checkedAt: r.checkedAt,
    };
  });
  return [...others, ...xs.map(fromXStock)];
}

/** Open before closed, then cheapest. */
const better = (a: Equivalent, b: Equivalent) => Number(b.tradingOpen) - Number(a.tradingOpen) || (a.costPct ?? 99) - (b.costPct ?? 99);

/**
 * Every equivalent that passed its last price check, one per underlying share: the best of the issuers that
 * have it (one that can be bought now first, then the cheapest). Never blocks the list for long.
 */
export async function equivalents(): Promise<Equivalent[]> {
  const all = await allEquivalents();
  const best = new Map<string, Equivalent>();
  for (const e of all) {
    const key = e.ticker;
    const cur = best.get(key);
    if (!cur || better(e, cur) < 0) best.set(key, e);
  }
  return [...best.values()];
}

/**
 * The equivalent to offer for a Coinbase stock row. Matched by ISIN when both sides have one, else by the
 * ticker from the issuer's own list. Returns the best passing one (open now, then cheapest).
 */
export function pickEquivalent(all: Equivalent[], row: { symbol: string; isin: string | null }): Equivalent | null {
  const t = plainTicker(row.symbol);
  const matches = all.filter((e) => (row.isin && e.isin ? e.isin === row.isin : e.ticker === t));
  return matches.sort(better)[0] ?? null;
}

/**
 * One equivalent by its mint, whichever issuer. One that didn't pass its last price check is still found when
 * it's on an issuer's list (costPct null), so an order already under way can always be finished or brought
 * back; every buy takes its own live price check before any money moves.
 */
export async function equivalentByMint(mint: string): Promise<Equivalent | null> {
  const listed = (await allEquivalents()).find((e) => e.mint === mint);
  if (listed) return listed;
  const c = [...(await ondoCandidates().catch(() => [])), ...(await backpackCandidates().catch(() => []))].find((x) => x.mint === mint);
  if (!c) return null;
  const isOndo = c.issuer === 'ondo';
  const market = await ondoMarket();
  const live = (await jupiter([mint]).catch(() => new Map())).get(mint);
  return {
    issuer: c.issuer,
    chain: 'solana',
    mint,
    symbol: c.symbol,
    name: c.name,
    decimals: c.decimals,
    logo: c.logo,
    isin: c.isin,
    ticker: c.ticker,
    route: isOndo ? 'ondo' : 'relay',
    costPct: null,
    liquidityUsd: live?.liquidity != null ? Math.round(live.liquidity) : null,
    price: live?.usdPrice ?? null,
    change24hPct: live?.stats24h?.priceChange ?? null,
    issuerName: ISSUER_NAME[c.issuer],
    signatures: isOndo ? 2 : 1,
    hours: isOndo ? '24/5' : '24/7',
    tradingOpen: isOndo ? market.open : true,
    opensAt: isOndo ? market.opensAt : null,
    sharesPerToken: null,
    referenceSource: null,
    checkedAt: null,
  };
}

/** Keeps the price check and the Ondo market probe running. Started with the xStocks warm-up (API process). */
export function warmEquivalents() {
  const scan = () => scanEquivalents().catch((err) => log.warn({ err }, 'equivalents price check failed'));
  // After the xStocks scan has had a head start on the shared Jupiter and Relay limits.
  const first = setTimeout(scan, 90_000);
  const scanTimer = setInterval(scan, 60 * 60_000);
  const probeTimer = setInterval(() => void probeOndo().catch(() => {}), 2 * 60_000);
  const offHoursTimer = setInterval(() => void refreshOffHours().catch((err) => log.debug({ err }, 'off-hours refresh failed')), 10 * 60_000);
  // Ondo just opened: check prices now rather than at the next hourly run.
  let wasOpen = ondoSession(new Date()) !== 'closed';
  const openTimer = setInterval(() => {
    const open = ondoSession(new Date()) !== 'closed';
    if (open && !wasOpen) setTimeout(scan, 5 * 60_000).unref();
    wasOpen = open;
  }, 60_000);
  // Orders move along without anyone watching: Ondo ones waiting on the bridge (or a return), and the phone is
  // told; Relay ones until delivered, so every delivery gets its receipt.
  let advancing = false;
  const advanceTimer = setInterval(() => {
    if (advancing) return;
    advancing = true;
    void Promise.all([
      import('./ondo.js').then((m) => m.advanceOndoOrders()),
      import('../xstocks/index.js').then((m) => m.advanceRelayOrders()),
    ])
      .catch((err) => log.debug({ err }, 'ondo orders not advanced'))
      .finally(() => {
        advancing = false;
      });
  }, 20_000);
  for (const t of [first, scanTimer, probeTimer, offHoursTimer, openTimer, advanceTimer]) t.unref();
  return () => {
    clearInterval(advanceTimer);
    clearTimeout(first);
    clearInterval(scanTimer);
    clearInterval(probeTimer);
    clearInterval(offHoursTimer);
    clearInterval(openTimer);
  };
}
