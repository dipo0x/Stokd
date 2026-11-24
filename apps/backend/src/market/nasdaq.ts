/**
 * The underlying share's price, from Nasdaq's public website API (api.nasdaq.com, no key): last sale,
 * change against the previous close, market status, one-minute intraday points (pre-market and
 * after-hours included) and daily history. It covers every one of the ~415 Coinbase tickers, NYSE-listed
 * ones too, which no other keyless source does.
 *
 * TERMS: Nasdaq's site terms license its data "solely for your personal, non-commercial use". Showing it
 * in Stokd is a licensing risk the founder accepted knowingly for the hackathon (Nov 2026). Everything
 * Nasdaq-specific stays in this one file so a licensed feed can replace it: callers only use
 * `shareQuote`, `cachedQuote`, `shareIntraday`, `shareDaily`, `nasdaqTicker` and `scheduleNasdaqSweep`.
 *
 * The API is undocumented and flaky (about one call in seven answers "Error while calling vendor", each
 * takes 2 to 4 s). So it is never called by the apps, and requests never wait on it for long: a background
 * sweep keeps every ticker's quote in the shared cache, a little at a time, and readers take what is there.
 */
import { and, eq } from 'drizzle-orm';

import { peek, shared, warm } from '../cache.js';
import { db, schema } from '../db/client.js';
import { log as rootLog } from '../env.js';
import { backoff, request } from './fetch.js';
import { MARKET_CHAIN_ID } from './sync.js';

const log = rootLog.child({ mod: 'nasdaq' });

const API = 'https://api.nasdaq.com/api/quote';
/** The API turns away clients that don't look like its own website (HTTP/2 resets for curl's defaults). */
const HEADERS = {
  'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
  accept: 'application/json, text/plain, */*',
  'accept-language': 'en-US,en;q=0.9',
  origin: 'https://www.nasdaq.com',
  referer: 'https://www.nasdaq.com/',
};

export type MarketStatus = 'open' | 'pre' | 'after' | 'closed';

export type ShareQuote = {
  /** The ticker as Nasdaq knows it ("BRK.B"). */
  ticker: string;
  /** Listing venue, tidied: "Nasdaq", "NYSE", "NYSE American", ... */
  exchange: string | null;
  /** Last sale of ONE SHARE in USD (not a token: apply the multiplier). */
  lastSale: number;
  change: number | null;
  /** Change against the previous close, in percent. */
  changePct: number | null;
  previousClose: number | null;
  marketStatus: MarketStatus | null;
  /** When the last sale printed. A date-only stamp (market closed) is taken as that day's 16:00 ET close. */
  lastTradeAt: string | null;
  /** False when Nasdaq gave only a date (the market is closed and this is the close). */
  lastTradeHasTime: boolean;
  /** Nasdaq's own flag; false means delayed. */
  realTime: boolean;
  fetchedAt: string;
};

export type SharePoint = { t: number; v: number };

// ---------------------------------------------------------------- tickers

/**
 * Coinbase token symbol -> the ticker Nasdaq's quote API wants: drop the issuer's trailing "c". Class
 * shares keep their dot: "BRK.Bc" -> "BRK.B" (checked live; "BRK-B", "BRK^B" and "BRKB" answer "Symbol
 * not exists", and "BRK.B" sometimes needs a retry like any other ticker).
 */
export function nasdaqTicker(tokenSymbol: string): string {
  return tokenSymbol.trim().replace(/c$/, '').toUpperCase();
}

// ---------------------------------------------------------------- parsing (pure)

/** "$1,102.15" -> 1102.15; "N/A", "" or junk -> null. */
export function parseMoney(s: string | null | undefined): number | null {
  if (s == null) return null;
  const n = Number(String(s).replace(/[$,\s]/g, ''));
  return String(s).trim() !== '' && Number.isFinite(n) ? n : null;
}

/** "-1.79%" -> -1.79. */
export function parsePct(s: string | null | undefined): number | null {
  if (s == null) return null;
  return parseMoney(String(s).replace('%', ''));
}

/** Nasdaq's wording -> ours. Unknown wording is null rather than a guess. */
export function normalizeStatus(s: string | null | undefined): MarketStatus | null {
  const v = (s ?? '').toLowerCase();
  if (!v) return null;
  if (v.includes('pre')) return 'pre';
  if (v.includes('after') || v.includes('post')) return 'after';
  if (v.includes('closed')) return 'closed';
  if (v.includes('open')) return 'open';
  return null;
}

/** "NASDAQ-GS" -> "Nasdaq", "NYSE" stays, "NYSE American" stays. */
export function normalizeExchange(s: string | null | undefined): string | null {
  const v = (s ?? '').trim();
  if (!v) return null;
  if (/^nasdaq/i.test(v)) return 'Nasdaq';
  if (/^nyse\s*(mkt|american)/i.test(v)) return 'NYSE American';
  if (/^nyse\s*arca/i.test(v)) return 'NYSE Arca';
  if (/^nyse/i.test(v)) return 'NYSE';
  return v;
}

const NY = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

/** New York wall-clock fields of an instant. */
export function nyParts(ms: number) {
  const p = Object.fromEntries(NY.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { y: +p.year!, mo: +p.month!, d: +p.day!, h: +p.hour! % 24, mi: +p.minute!, s: +p.second! };
}

/** The instant (epoch ms) at New York wall-clock time y-mo-d h:mi. Handles EST/EDT. */
export function nyToEpoch(y: number, mo: number, d: number, h = 0, mi = 0): number {
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  // New York is 4 or 5 hours behind UTC; correct the guess by the offset seen at that instant (twice, for the switch-over hour).
  let guess = wall + 5 * 3600_000;
  for (let i = 0; i < 2; i++) {
    const p = nyParts(guess);
    guess += wall - Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi);
  }
  return guess;
}

/** Nasdaq's chart `x` is New York wall-clock time written as if it were UTC. This turns it into a real instant. */
export function nasdaqWallToEpoch(x: number): number {
  const d = new Date(x);
  return nyToEpoch(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes());
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/**
 * "Nov 20, 2026" (closed: the close) or "Nov 23, 2026 10:35 AM ET" (trading). Returns the instant and
 * whether a time was given; a bare date is that day's 16:00 ET close.
 */
export function parseLastTrade(s: string | null | undefined): { at: number; hasTime: boolean } | null {
  const m = /([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),\s*(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::\d{2})?\s*([AP]M))?/i.exec(s ?? '');
  if (!m) return null;
  const mo = MONTHS.indexOf(m[1]!.toLowerCase()) + 1;
  if (mo === 0) return null;
  if (!m[4]) return { at: nyToEpoch(+m[3]!, mo, +m[2]!, 16, 0), hasTime: false };
  let h = +m[4] % 12;
  if (m[6]!.toUpperCase() === 'PM') h += 12;
  return { at: nyToEpoch(+m[3]!, mo, +m[2]!, h, +m[5]!), hasTime: true };
}

type InfoBody = {
  data: {
    symbol?: string;
    exchange?: string;
    marketStatus?: string;
    primaryData?: {
      lastSalePrice?: string;
      netChange?: string;
      percentageChange?: string;
      lastTradeTimestamp?: string;
      isRealTime?: boolean;
    };
  } | null;
  status?: { rCode?: number; bCodeMessage?: { code: number; errorMessage: string }[] | null };
};

/** A quote from an `info` answer; null when it carries no usable price. */
export function parseInfo(body: InfoBody, ticker: string, now = Date.now()): ShareQuote | null {
  const d = body.data;
  const p = d?.primaryData;
  const lastSale = parseMoney(p?.lastSalePrice);
  if (!d || !p || lastSale == null || lastSale <= 0) return null;
  const change = parseMoney(p.netChange);
  const trade = parseLastTrade(p.lastTradeTimestamp);
  return {
    ticker: d.symbol ?? ticker,
    exchange: normalizeExchange(d.exchange),
    lastSale,
    change,
    changePct: parsePct(p.percentageChange),
    previousClose: change != null ? Math.round((lastSale - change) * 1e6) / 1e6 : null,
    marketStatus: normalizeStatus(d.marketStatus),
    lastTradeAt: trade ? new Date(trade.at).toISOString() : null,
    lastTradeHasTime: trade?.hasTime ?? false,
    realTime: p.isRealTime === true,
    fetchedAt: new Date(now).toISOString(),
  };
}

type ChartBody = {
  data: { chart?: { x: number; y: number; z?: { dateTime?: string } }[] | null; previousClose?: string } | null;
};

/** Points of a `chart` answer, real instants (unix seconds), oldest first. Daily rows are placed at 16:00 ET. */
export function parseChart(body: ChartBody, daily: boolean): SharePoint[] {
  const rows = body.data?.chart ?? [];
  const out: SharePoint[] = [];
  for (const r of rows) {
    if (!Number.isFinite(r.x) || !Number.isFinite(r.y) || r.y <= 0) continue;
    const ms = daily ? nasdaqWallToEpoch(r.x + 16 * 3600_000) : nasdaqWallToEpoch(r.x);
    out.push({ t: Math.floor(ms / 1000), v: r.y });
  }
  return out.sort((a, b) => a.t - b.t);
}

type HistoricalBody = { data: { tradesTable?: { rows?: { date?: string; close?: string }[] | null } | null } | null };

/** Daily closes from the `historical` table ("11/20/2026", "$217.71"), at 16:00 ET, oldest first. */
export function parseHistorical(body: HistoricalBody): SharePoint[] {
  const out: SharePoint[] = [];
  for (const r of body.data?.tradesTable?.rows ?? []) {
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(r.date ?? '');
    const v = parseMoney(r.close);
    if (!m || v == null || v <= 0) continue;
    out.push({ t: Math.floor(nyToEpoch(+m[3]!, +m[1]!, +m[2]!, 16, 0) / 1000), v });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** A "vendor error" or "something went wrong" in a 200 answer: worth another try, unlike "Symbol not exists". */
export function transientError(body: { data?: unknown; status?: InfoBody['status'] }): boolean {
  if (body.data) return false;
  const codes = body.status?.bCodeMessage?.map((m) => m.code) ?? [];
  // 1001: symbol does not exist. Everything else seen (3004 vendor, 1000 "try again later") is transient.
  return !codes.includes(1001);
}

// ---------------------------------------------------------------- sessions

/** Pre-market to after-hours on a weekday (holidays not known: those just get polled more than needed). */
export function inSession(now = Date.now()): boolean {
  const p = nyParts(now);
  const dow = new Date(Date.UTC(p.y, p.mo - 1, p.d)).getUTCDay();
  if (dow === 0 || dow === 6) return false;
  const minutes = p.h * 60 + p.mi;
  return minutes >= 4 * 60 && minutes < 20 * 60;
}

/**
 * How long a quote stays good: 30 minutes in a session (a full sweep at the pace below takes about that
 * long; a stock someone opens is refreshed on the spot), 6 hours while the market is shut.
 */
export function quoteTtlMs(now = Date.now()): number {
  return inSession(now) ? 30 * 60_000 : 6 * 3600_000;
}

// ---------------------------------------------------------------- network

/**
 * One Nasdaq call at a time, 3 s apart. Measured live (Nov 2026): one call every 4 to 5 s answered 19
 * of 20; the "vendor errors" come in spells of 15 to 30 s that hit every ticker and every header set
 * alike, and a burst of about one call a second drew spells lasting minutes.
 */
const MAX_CONCURRENT = 1;
const GAP_MS = 3_000;
/** After this many vendor errors in a row Nasdaq is left alone for a while, so a block isn't prolonged. */
const PAUSE_AFTER = 6;
const PAUSE_MS = 2 * 60_000;
let failsInARow = 0;
let pausedUntil = 0;
let active = 0;
const queue: (() => void)[] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms).unref?.());

/** Waits for a slot. `urgent` (someone has the page open) goes ahead of the background sweep. */
async function turn<T>(fn: () => Promise<T>, urgent = false): Promise<T> {
  if (active >= MAX_CONCURRENT) await new Promise<void>((r) => (urgent ? queue.unshift(r) : queue.push(r)));
  active++;
  try {
    return await fn();
  } finally {
    await sleep(GAP_MS);
    active--;
    queue.shift()?.();
  }
}

/**
 * GET a Nasdaq path, retrying a transient error once, 12 to 20 s later. Null for a ticker Nasdaq
 * doesn't know. Throws at once while paused after a run of errors.
 */
async function nasdaqGet<T extends { data?: unknown; status?: InfoBody['status'] }>(path: string, urgent = false): Promise<T | null> {
  let last: Error = new Error('nasdaq not reached');
  for (let attempt = 0; attempt < 2; attempt++) {
    if (Date.now() < pausedUntil) throw new Error('nasdaq paused after repeated vendor errors');
    try {
      const body = JSON.parse(await turn(() => request(`${API}/${path}`, { headers: HEADERS, timeoutMs: 10_000, attempts: 1 }), urgent)) as T;
      if (body.data || !transientError(body)) {
        failsInARow = 0;
        return body.data ? body : null;
      }
      last = new Error(`nasdaq: ${body.status?.bCodeMessage?.[0]?.errorMessage ?? 'no data'}`);
    } catch (err) {
      last = err as Error;
    }
    if (++failsInARow >= PAUSE_AFTER) {
      pausedUntil = Date.now() + PAUSE_MS;
      failsInARow = 0;
      log.warn({ pauseMs: PAUSE_MS }, 'nasdaq keeps failing; pausing');
      break;
    }
    // Wait out the spell before the one retry.
    await sleep(12_000 + backoff(attempt, 4_000, 8_000));
  }
  throw last;
}

/** For the status page and tests: whether calls are paused right now. */
export const nasdaqPaused = () => Date.now() < pausedUntil;

/** Which Nasdaq asset class a ticker answers to: most are `stocks`, funds such as SPY or QQQ only answer as `etf`. */
const assetClass = new Map<string, 'stocks' | 'etf'>();

/** `nasdaqGet` for a ticker, as a stock and, if Nasdaq doesn't know it as one, as an ETF. Remembers the class that answered. */
async function tickerGet<T extends { data?: unknown; status?: InfoBody['status'] }>(ticker: string, path: (cls: 'stocks' | 'etf') => string, urgent = false): Promise<T | null> {
  const known = assetClass.get(ticker);
  for (const cls of known ? [known] : (['stocks', 'etf'] as const)) {
    const body = await nasdaqGet<T>(path(cls), urgent);
    if (body) {
      assetClass.set(ticker, cls);
      return body;
    }
  }
  return null;
}

const enc = (ticker: string) => encodeURIComponent(ticker);
const quoteKey = (ticker: string) => `nasdaq:q:v1:${ticker}`;
const dailyKey = (ticker: string) => `nasdaq:d:v1:${ticker}`;

async function loadQuote(ticker: string, urgent = false): Promise<ShareQuote | null> {
  const body = await tickerGet<InfoBody>(ticker, (cls) => `${enc(ticker)}/info?assetclass=${cls}`, urgent);
  return body ? parseInfo(body, ticker) : null;
}

const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * A year of daily closes from `chart`; for tickers whose chart Nasdaq can't serve (class shares such as
 * BRK.B answer "Something went wrong" every time, checked live) the `historical` table instead.
 */
async function loadDaily(ticker: string, urgent = false): Promise<SharePoint[] | null> {
  const now = Date.now();
  const range = `fromdate=${ymd(now - 366 * 86_400_000)}&todate=${ymd(now)}`;
  const body = ticker.includes('.') ? null : await tickerGet<ChartBody & InfoBody>(ticker, (cls) => `${enc(ticker)}/chart?assetclass=${cls}&${range}`, urgent).catch(() => null);
  let pts = body ? parseChart(body, true) : [];
  if (pts.length < 2) {
    const hist = await tickerGet<HistoricalBody & InfoBody>(ticker, (cls) => `${enc(ticker)}/historical?assetclass=${cls}&${range}&limit=400`, urgent);
    pts = hist ? parseHistorical(hist) : [];
  }
  return pts.length ? pts : null;
}

/** Refreshes running right now, so a page view and the sweep never ask Nasdaq for the same ticker twice. */
const inflight = new Map<string, Promise<ShareQuote | null>>();

function refreshQuote(ticker: string, urgent = false): Promise<ShareQuote | null> {
  const running = inflight.get(ticker);
  if (running) return running;
  const p = (async () => {
    const q = await loadQuote(ticker, urgent);
    // A ticker Nasdaq doesn't know is remembered too (as null), so it isn't asked again every sweep.
    await warm(quoteKey(ticker), Math.round(quoteTtlMs() / 1000), async () => q);
    return q;
  })().finally(() => inflight.delete(ticker));
  inflight.set(ticker, p);
  return p;
}

/** The cached quote for a ticker, however old (check `fetchedAt`). Never touches Nasdaq. */
export async function cachedQuote(ticker: string): Promise<ShareQuote | null> {
  return (await peek<ShareQuote | null>(quoteKey(ticker)))?.value ?? null;
}

/**
 * A quote for one ticker: the cached one while fresh; otherwise a refresh is started and awaited for at
 * most `waitMs`, after which the older cached quote (or null) is answered and the refresh carries on.
 */
export async function shareQuote(ticker: string, waitMs = 2_500): Promise<ShareQuote | null> {
  const hit = await peek<ShareQuote | null>(quoteKey(ticker));
  if (hit && Date.now() - hit.at < quoteTtlMs()) return hit.value;
  const fresh = refreshQuote(ticker, true).catch(() => null);
  const timedOut = sleep(waitMs).then(() => undefined);
  const got = await Promise.race([fresh, timedOut]);
  return got ?? hit?.value ?? null;
}

/** Today's (or the last session's) one-minute points, 04:00 to 20:00 ET. Cached; a request waits at most `waitMs`. */
export function shareIntraday(ticker: string, waitMs = 3_000): Promise<SharePoint[] | null> {
  // Nasdaq's chart never answers for class shares (BRK.B): no intraday points exist for them here.
  if (ticker.includes('.')) return Promise.resolve(null);
  const load = shared(`nasdaq:i:v1:${ticker}`, (v: SharePoint[] | null) => (v ? (inSession() ? 5 * 60 : 60 * 60) : 0), async () => {
    const body = await tickerGet<ChartBody & InfoBody>(ticker, (cls) => `${enc(ticker)}/chart?assetclass=${cls}`, true);
    const pts = body ? parseChart(body, false) : [];
    return pts.length > 1 ? pts : null;
  }).catch(() => null);
  return Promise.race([load, sleep(waitMs).then(() => null)]);
}

/** A year of daily closes (16:00 ET), oldest first. Kept warm by the sweep; a request waits at most `waitMs`. */
export async function shareDaily(ticker: string, waitMs = 3_000): Promise<SharePoint[] | null> {
  const hit = await peek<SharePoint[] | null>(dailyKey(ticker));
  if (hit?.value) return hit.value;
  const load = warm(dailyKey(ticker), 12 * 3600, () => loadDaily(ticker, true))
    .then(() => peek<SharePoint[] | null>(dailyKey(ticker)))
    .then((h) => h?.value ?? null)
    .catch(() => null);
  return Promise.race([load, sleep(waitMs).then(() => null)]);
}

/** Cached daily closes only, never a call. */
export async function cachedDaily(ticker: string): Promise<SharePoint[] | null> {
  return (await peek<SharePoint[] | null>(dailyKey(ticker)))?.value ?? null;
}

// ---------------------------------------------------------------- the sweep

async function listedTickers(): Promise<string[]> {
  const rows = await db
    .select({ symbol: schema.stocks.symbol })
    .from(schema.stocks)
    .where(and(eq(schema.stocks.chainId, MARKET_CHAIN_ID), eq(schema.stocks.active, true)));
  return [...new Set(rows.map((r) => nasdaqTicker(r.symbol)))];
}

type Log = { info: (o: object, m: string) => void; warn: (o: object, m: string) => void };

/**
 * Keeps every listed ticker's quote (and, less often, its daily history) in the shared cache. Each pass
 * takes only what is stale, oldest first, at the gentle pace `turn` allows; passes never overlap. With
 * Redis, several API instances share the work: what one refreshed is fresh for the others.
 */
export function scheduleNasdaqSweep(logger: Log = log): () => void {
  let stopped = false;
  let busy = false;
  const pass = async () => {
    if (busy || stopped) return;
    busy = true;
    const started = Date.now();
    let quotes = 0;
    let failed = 0;
    let daily = 0;
    try {
      const tickers = await listedTickers();
      const ttl = quoteTtlMs();
      const ages = await Promise.all(tickers.map(async (t) => ({ t, at: (await peek(quoteKey(t)))?.at ?? 0 })));
      const stale = ages.filter((a) => Date.now() - a.at >= ttl).sort((a, b) => a.at - b.at);
      for (const { t } of stale) {
        if (stopped || nasdaqPaused()) break;
        try {
          await refreshQuote(t);
          quotes++;
        } catch {
          failed++;
        }
      }
      // Daily history only moves once a day: refresh what's older than 12 hours, a few dozen per pass.
      for (const t of tickers) {
        if (stopped || daily >= 40 || nasdaqPaused()) break;
        const hit = await peek(dailyKey(t));
        if (hit && Date.now() - hit.at < 12 * 3600_000) continue;
        await warm(dailyKey(t), 12 * 3600, () => loadDaily(t)).catch(() => undefined);
        daily++;
      }
      if (quotes || failed || daily) logger.info({ quotes, failed, daily, ms: Date.now() - started }, 'nasdaq sweep');
    } catch (err) {
      logger.warn({ err: (err as Error).message }, 'nasdaq sweep failed');
    } finally {
      busy = false;
    }
  };
  const first = setTimeout(() => void pass(), 15_000);
  first.unref();
  const timer = setInterval(() => void pass(), 60_000);
  timer.unref();
  return () => {
    stopped = true;
    clearTimeout(first);
    clearInterval(timer);
  };
}
