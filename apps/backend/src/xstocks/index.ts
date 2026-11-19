/**
 * Stocks that aren't on Base, bought from Base.
 *
 * The catalog is Backed's xStocks (tokenized US stocks on Solana): the issuer's own list, priced and sized by
 * Jupiter, keeping only stocks with a real market and that Base doesn't already have. A buy is one Relay
 * order: the person pays USDC on Base (their wallet signs an approve and a deposit to Relay's depository) and
 * Relay delivers the xStock to their own Solana address. Stokd never holds the money or the stock.
 */
import { and, eq } from 'drizzle-orm';
import { decodeFunctionData, erc20Abi, type Address, type Hex } from 'viem';

import { shared, warm } from '../cache.js';
import { db, schema } from '../db/client.js';
import { env, log as rootLog } from '../env.js';
import { HttpError } from '../http.js';
import { BASE_USDC } from '../market/dex.js';
import { MARKET_CHAIN_ID } from '../market/sync.js';

const log = rootLog.child({ mod: 'xstocks' });

export const SOLANA_CHAIN_ID = 792703809; // Relay's id for Solana
const RELAY = 'https://api.relay.link';
const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
/**
 * Below this much liquidity on Jupiter a stock isn't listed. Kept low on purpose: Relay can route through
 * venues Jupiter's number doesn't count, and every buy is checked against MAX_COST_PCT before it's offered.
 */
const MIN_LIQUIDITY_USD = 1_000;
/** A quote that loses more than this (fees plus price impact) is refused rather than shown as a buy. */
export const MAX_COST_PCT = 3;

export type XStock = {
  /** Plain ticker, e.g. "COIN". */
  symbol: string;
  name: string;
  mint: string;
  decimals: number;
  logo: string | null;
  price: number | null;
  change24hPct: number | null;
  liquidityUsd: number;
  /** Fees plus price impact of a $25 buy at the last check, in percent. */
  costPct: number | null;
};

type Asset = {
  symbol: string;
  name: string;
  logo?: string | null;
  isTradingHalted?: boolean;
  underlying?: { exchange?: { country?: string } | null } | null;
  deployments?: { network: string; address: string }[];
};

/** GET or POST JSON, waiting and trying again (up to 3 times) when the other side says it's busy. */
async function json<T>(url: string, init?: RequestInit): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(15_000) });
    const body = await res.json().catch(() => null);
    if (res.ok) return body as T;
    if ((res.status === 429 || res.status >= 500) && attempt < 5) {
      // Wait as long as the other side says: Retry-After, or Jupiter's x-ratelimit-reset (epoch seconds).
      const reset = Number(res.headers.get('x-ratelimit-reset')) * 1000 - Date.now();
      const wait = Number(res.headers.get('retry-after')) * 1000 || (reset > 0 ? reset + 500 : 1500 * 2 ** attempt);
      await new Promise((r) => setTimeout(r, Math.min(wait, 15_000)));
      continue;
    }
    log.warn({ host: new URL(url).host, status: res.status }, 'upstream refused');
    throw new HttpError(502, 'upstream', (body as { message?: string } | null)?.message ?? `Upstream ${res.status}`);
  }
}

/** The issuer's list: every xStock with a Solana mint, listed in the US and not halted. About 1,100. */
async function issuerCatalog() {
  return shared('xstocks:catalog', 6 * 3600, async () => {
    const out: { symbol: string; name: string; logo: string | null; mint: string }[] = [];
    const page = (n: number) =>
      json<{ nodes: Asset[]; page: { hasNextPage: boolean } }>(`https://api.xstocks.fi/api/v2/public/assets?page=${n}`, {
        headers: { accept: 'application/json', 'user-agent': 'stokd-backend' },
      });
    // Four pages at a time (about 16 in all): fast enough for the cache's time limit, gentle on the issuer's API.
    let more = true;
    for (let first = 0; more && first < 40; first += 4) {
      const pages = await Promise.all([0, 1, 2, 3].map((i) => page(first + i)));
      for (const d of pages) {
        for (const a of d.nodes) {
          const sol = a.deployments?.find((x) => x.network === 'Solana');
          if (!sol || a.isTradingHalted || a.underlying?.exchange?.country !== 'US') continue;
          out.push({ symbol: a.symbol, name: a.name.replace(/ xStock$/, ''), logo: a.logo ?? null, mint: sol.address });
        }
      }
      more = pages.every((d) => d.page.hasNextPage);
    }
    return out;
  });
}

type JupToken = { id: string; decimals: number; usdPrice?: number; liquidity?: number; icon?: string; stats24h?: { priceChange?: number } };

/**
 * Price and depth for many mints, 100 per request, one request at a time and a little apart: Jupiter's
 * free API refuses requests that come too fast.
 */
async function jupiter(mints: string[], gapMs = 0) {
  const found = new Map<string, JupToken>();
  for (let i = 0; i < mints.length; i += 100) {
    if (i > 0 && gapMs) await new Promise((r) => setTimeout(r, gapMs));
    const rows = await json<JupToken[]>(`https://lite-api.jup.ag/tokens/v2/search?query=${mints.slice(i, i + 100).join(',')}`);
    for (const t of rows) found.set(t.id, t);
  }
  return found;
}

type Liquid = { mint: string; decimals: number; icon: string | null; costPct: number | null };
const LIQUID_KEY = 'xstocks:liquid';
const LIQUID_TTL = 6 * 3600;
let scanning: Promise<Liquid[]> | null = null;

/**
 * Which of the issuer's ~1,100 stocks have a real market on Solana. Checking them all takes about a dozen
 * paced requests, longer than a cache load may run, so it's a background scan that stores its answer when
 * done (warmXStocks runs it every 10 minutes). Depth changes slowly, so a few hours' old answer is fine.
 */
function scanLiquid(): Promise<Liquid[]> {
  scanning ??= (async () => {
    const market = await jupiter((await issuerCatalog()).map((c) => c.mint), 2200);
    const catalog = new Map((await issuerCatalog()).map((c) => [c.mint, c]));
    const base = new Set(await onBase());
    const deep = [...market.values()].filter(
      (m) => (m.liquidity ?? 0) >= MIN_LIQUIDITY_USD && !base.has(catalog.get(m.id)?.symbol.replace(/x$/, '').toUpperCase() ?? ''),
    );
    // Then a real $25 quote for each: only stocks Relay can actually deliver for under MAX_COST_PCT are listed.
    const liquid: Liquid[] = [];
    for (const m of deep) {
      const q = await relayQuote(QUOTE_ONLY_EVM, QUOTE_ONLY_SOL, m.id, '25000000').then(summary, () => null);
      if (q?.costPct != null && q.costPct <= MAX_COST_PCT) liquid.push({ mint: m.id, decimals: m.decimals, icon: m.icon ?? null, costPct: q.costPct });
    }
    await warm(LIQUID_KEY, LIQUID_TTL, async () => liquid);
    log.info({ liquid: liquid.length }, 'xstocks depth scan done');
    return liquid;
  })().finally(() => {
    scanning = null;
  });
  return scanning;
}

async function liquidMints() {
  return shared(LIQUID_KEY, LIQUID_TTL, async () => {
    // Nothing stored yet (a fresh deploy): wait for the scan a little, else ask the caller to come back.
    const scan = scanLiquid();
    const slow = new Promise<never>((_, no) =>
      setTimeout(() => no(new HttpError(503, 'warming_up', 'Still loading these stocks. Try again in a minute.')), 20_000).unref(),
    );
    return Promise.race([scan, slow]);
  });
}

/** Live price, 24h change and depth for the liquid stocks: one request, every minute. */
async function livePrices(mints: string[]) {
  return shared(`xstocks:prices:${mints.length}`, 60, async () => {
    const market = await jupiter(mints);
    return Object.fromEntries(
      [...market.values()].map((m) => [m.id, { price: m.usdPrice ?? null, change: m.stats24h?.priceChange ?? null, liquidity: m.liquidity ?? 0 }]),
    ) as Record<string, { price: number | null; change: number | null; liquidity: number }>;
  });
}

/** Tickers Stokd already sells on Base, so the same stock isn't offered twice. */
async function onBase() {
  return shared('xstocks:on-base', 600, async () => {
    const rows = await db.select({ symbol: schema.stocks.symbol }).from(schema.stocks).where(eq(schema.stocks.chainId, MARKET_CHAIN_ID));
    return rows.map((r) => r.symbol?.replace(/c$/, '').toUpperCase()).filter((x): x is string => !!x);
  });
}

/**
 * What can be bought from Base right now: real markets only, deepest first. Built from three caches of
 * different speeds (the issuer's list, which stocks are liquid, live prices), each kept warm by
 * warmXStocks, so a request only ever combines answers that are already there.
 */
export async function listXStocks(): Promise<XStock[]> {
  const [catalog, liquid, base] = await Promise.all([issuerCatalog(), liquidMints(), onBase()]);
  const onBaseSet = new Set(base);
  const info = new Map(catalog.map((c) => [c.mint, c]));
  const picked = liquid.filter((l) => {
    const c = info.get(l.mint);
    return c && !onBaseSet.has(c.symbol.replace(/x$/, '').toUpperCase());
  });
  const prices = picked.length ? await livePrices(picked.map((p) => p.mint).sort()) : {};
  return picked
    .map((l) => {
      const c = info.get(l.mint)!;
      const p = prices[l.mint];
      return {
        symbol: c.symbol.replace(/x$/, ''),
        name: c.name,
        mint: l.mint,
        decimals: l.decimals,
        logo: c.logo ?? l.icon,
        price: p?.price ?? null,
        change24hPct: p?.change ?? null,
        liquidityUsd: Math.round(p?.liquidity ?? 0),
        costPct: l.costPct,
      };
    })
    .sort((a, b) => b.liquidityUsd - a.liquidityUsd);
}

/** Keeps the xStock caches filled ahead of requests: depth every 10 minutes, prices every 50 seconds. Started by the API process. */
export function warmXStocks() {
  // One layer at a time, so each slow step starts with the one before it already cached and stays inside the
  // cache's time limit.
  const prices = () => listXStocks().catch((err) => log.warn({ err }, 'xstocks price warm-up failed'));
  const scan = () => scanLiquid().then(prices, (err) => log.warn({ err }, 'xstocks depth scan failed'));
  void scan();
  const priceTimer = setInterval(prices, 50_000);
  const scanTimer = setInterval(scan, 10 * 60_000);
  priceTimer.unref();
  scanTimer.unref();
  return () => {
    clearInterval(priceTimer);
    clearInterval(scanTimer);
  };
}

export async function xstockByMint(mint: string) {
  const s = (await listXStocks()).find((x) => x.mint === mint);
  if (!s) throw new HttpError(404, 'not_found', 'That stock can’t be bought from Base right now');
  return s;
}

// ---------------------------------------------------------------- Relay

type RelayStep = { id: string; requestId?: string; items: { data: { to: string; data: string; value: string; chainId: number } }[] };
type RelayQuote = {
  steps: RelayStep[];
  fees: Record<string, { amountUsd?: string }>;
  details: {
    currencyIn: { amount: string; amountUsd?: string };
    currencyOut: { amount: string; amountUsd?: string; minimumAmount?: string };
    timeEstimate?: number;
  };
};

const relayHeaders = () => ({ 'content-type': 'application/json', ...(env.RELAY_API_KEY && { 'x-api-key': env.RELAY_API_KEY }) });

/** Relay's own contracts on Base, read from Relay's chain list: the depository and the router pairs. */
async function relayTargets() {
  return shared('xstocks:relay-targets', 3600, async () => {
    const d = await json<{ chains: { id: number; contracts?: Record<string, unknown>; protocol?: { v2?: { depository?: string } } }[] }>(`${RELAY}/chains`);
    const base = d.chains.find((c) => c.id === MARKET_CHAIN_ID);
    const set = new Set<string>();
    const add = (v: unknown) => typeof v === 'string' && /^0x[0-9a-fA-F]{40}$/.test(v) && set.add(v.toLowerCase());
    add(base?.protocol?.v2?.depository);
    const c = base?.contracts ?? {};
    for (const k of ['erc20Router', 'approvalProxy']) add(c[k]);
    for (const v of ['v3', 'v3.2']) {
      const pair = c[v] as Record<string, unknown> | undefined;
      add(pair?.erc20Router);
      add(pair?.approvalProxy);
    }
    return [...set];
  });
}

export type XQuote = {
  amountIn: string;
  amountOut: string;
  minimumOut: string | null;
  valueOutUsd: number | null;
  feesUsd: number;
  costPct: number | null;
  seconds: number | null;
};

async function relayQuote(user: string, recipient: string, mint: string, amount: string) {
  return json<RelayQuote>(`${RELAY}/quote`, {
    method: 'POST',
    headers: relayHeaders(),
    body: JSON.stringify({
      user,
      recipient,
      originChainId: MARKET_CHAIN_ID,
      destinationChainId: SOLANA_CHAIN_ID,
      originCurrency: BASE_USDC,
      destinationCurrency: mint,
      amount,
      tradeType: 'EXACT_INPUT',
    }),
  });
}

function summary(q: RelayQuote): XQuote {
  const inUsd = Number(q.details.currencyIn.amount) / 1e6;
  const outUsd = q.details.currencyOut.amountUsd != null ? Number(q.details.currencyOut.amountUsd) : null;
  const feesUsd = Object.values(q.fees ?? {}).reduce((s, f) => s + (Number(f.amountUsd) || 0), 0);
  return {
    amountIn: q.details.currencyIn.amount,
    amountOut: q.details.currencyOut.amount,
    minimumOut: q.details.currencyOut.minimumAmount ?? null,
    valueOutUsd: outUsd,
    feesUsd: Math.round(feesUsd * 100) / 100,
    costPct: outUsd != null && inUsd > 0 ? Math.round(((inUsd - outUsd) / inUsd) * 10000) / 100 : null,
    seconds: q.details.timeEstimate ?? null,
  };
}

// A placeholder recipient for price-only quotes (nobody is paid; the quote is never executed).
const QUOTE_ONLY_EVM = '0x000000000000000000000000000000000000dEaD';
const QUOTE_ONLY_SOL = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';

/** Price of a buy, for showing before sign-in. */
export async function quoteBuy(mint: string, amount: string) {
  await xstockByMint(mint);
  return summary(await relayQuote(QUOTE_ONLY_EVM, QUOTE_ONLY_SOL, mint, amount));
}

export type Call = { to: Address; data: Hex; value: string };

/**
 * The wallet calls for a buy, checked before they're handed to the wallet: every call is on Base, sends no
 * ETH, and is either a USDC approve to one of Relay's contracts or a call to one of Relay's contracts.
 */
export async function buildBuy(wallet: string, solana: string, mint: string, amount: string) {
  const stock = await xstockByMint(mint);
  const q = await relayQuote(wallet, solana, mint, amount);
  const s = summary(q);
  if (s.costPct != null && s.costPct > MAX_COST_PCT) {
    throw new HttpError(409, 'too_costly', `Buying ${stock.symbol} now would cost ${s.costPct}% in fees and price impact. Try a smaller amount or later.`);
  }
  const targets = new Set(await relayTargets());
  const calls: Call[] = [];
  let requestId: string | null = null;
  for (const step of q.steps) {
    requestId ??= step.requestId ?? null;
    for (const item of step.items) {
      const d = item.data;
      const to = d.to.toLowerCase();
      if (d.chainId !== MARKET_CHAIN_ID || BigInt(d.value || '0') !== 0n) throw new HttpError(502, 'bad_route', 'Relay returned an unexpected transaction');
      if (to === BASE_USDC.toLowerCase()) {
        const { functionName, args } = decodeFunctionData({ abi: erc20Abi, data: d.data as Hex });
        if (functionName !== 'approve' || !targets.has(String(args[0]).toLowerCase())) throw new HttpError(502, 'bad_route', 'Relay asked to approve an unknown spender');
      } else if (!targets.has(to)) {
        throw new HttpError(502, 'bad_route', 'Relay returned a transaction to an unknown contract');
      }
      calls.push({ to: d.to as Address, data: d.data as Hex, value: '0' });
    }
  }
  if (!requestId || !/^0x[0-9a-f]{64}$/i.test(requestId)) throw new HttpError(502, 'bad_route', 'Relay returned no request id');
  return { stock, quote: s, calls, requestId };
}

type RelayStatus = { status?: string; inTxHashes?: string[]; txHashes?: string[] };

/** Where a Relay order stands, with the Base payment and the Solana delivery transactions. */
export async function relayStatus(requestId: string) {
  const d = await json<RelayStatus>(`${RELAY}/intents/status/v3?requestId=${requestId}`, { headers: relayHeaders() });
  const status = d.status === 'success' ? 'success' : d.status === 'failure' ? 'failure' : d.status === 'refund' ? 'refund' : 'pending';
  return { status, baseTx: d.inTxHashes?.[0] ?? null, solanaTx: d.txHashes?.[0] ?? null };
}

/** Refreshes the user's orders that haven't finished yet, then returns all of them, newest first. */
export async function ordersFor(userId: string) {
  const rows = await db.query.xstockOrders.findMany({ where: eq(schema.xstockOrders.userId, userId), orderBy: (o, { desc }) => desc(o.createdAt), limit: 100 });
  await Promise.all(
    rows
      .filter((r) => r.status === 'pending')
      .map(async (r) => {
        try {
          const s = await relayStatus(r.requestId);
          if (s.status === r.status && s.baseTx === r.baseTx && s.solanaTx === r.solanaTx) return;
          await db
            .update(schema.xstockOrders)
            .set({ status: s.status, baseTx: s.baseTx, solanaTx: s.solanaTx, updatedAt: new Date() })
            .where(and(eq(schema.xstockOrders.requestId, r.requestId), eq(schema.xstockOrders.userId, userId)));
          Object.assign(r, s);
        } catch (err) {
          log.warn({ err, requestId: r.requestId }, 'relay status failed');
        }
      }),
  );
  return rows;
}

// ---------------------------------------------------------------- Solana balances

type ParsedAccount = { account: { data: { parsed: { info: { mint: string; tokenAmount: { amount: string; uiAmountString: string } } } } } };

/** The xStocks held at a Solana address, valued at Jupiter's price. Read live from Solana. */
export async function holdings(solana: string) {
  const res = await json<{ result?: { value: ParsedAccount[] }; error?: { message: string } }>(env.SOLANA_RPC_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getTokenAccountsByOwner', params: [solana, { programId: TOKEN_2022 }, { encoding: 'jsonParsed' }] }),
  });
  if (res.error) throw new HttpError(502, 'solana_rpc', res.error.message);
  const catalog = await issuerCatalog();
  const bySym = new Map(catalog.map((c) => [c.mint, c]));
  const held = (res.result?.value ?? [])
    .map((a) => a.account.data.parsed.info)
    .filter((i) => bySym.has(i.mint) && BigInt(i.tokenAmount.amount) > 0n);
  const prices = held.length ? await jupiter(held.map((h) => h.mint)) : new Map<string, JupToken>();
  return held.map((h) => {
    const c = bySym.get(h.mint)!;
    const shares = Number(h.tokenAmount.uiAmountString);
    const price = prices.get(h.mint)?.usdPrice ?? null;
    return { symbol: c.symbol.replace(/x$/, ''), name: c.name, mint: h.mint, logo: c.logo, shares, price, value: price != null ? shares * price : null };
  });
}
