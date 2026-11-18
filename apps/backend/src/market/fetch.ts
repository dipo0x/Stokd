/**
 * Shared plumbing for the public market-data sources: one user agent, a timeout on every call,
 * capped retries with jittered exponential backoff (GETs only: they are idempotent), a per-host
 * circuit breaker, and a TTL cache that falls back to the last good answer.
 */
import { shared } from '../cache.js';
import { log as rootLog } from '../env.js';

const log = rootLog.child({ mod: 'source' });

// Generic client name: no personal contact details go to third-party services.
const USER_AGENT = 'Stokd/0.1 (market data client)';
const TIMEOUT_MS = 12_000;
/** Total tries per call, first one included. Kept small so a struggling source isn't stormed. */
const MAX_ATTEMPTS = 3;
/** Never wait longer than this between tries, whatever Retry-After asks. */
const MAX_BACKOFF_MS = 6_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** "Full jitter" backoff: a random wait up to base * 2^attempt, capped. Spreads retries from many callers apart. */
export function backoff(attempt: number, baseMs = 500, capMs = MAX_BACKOFF_MS) {
  return Math.round(Math.random() * Math.min(capMs, baseMs * 2 ** attempt));
}

// ---------------------------------------------------------------- circuit breaker

/**
 * Per host: after FAIL_THRESHOLD failures in a row the host is skipped for OPEN_MS, and calls fail
 * at once (callers then serve their cached / last good answer). After that one call is let through;
 * if it works the breaker closes, if not it opens again.
 */
const FAIL_THRESHOLD = 5;
const OPEN_MS = 30_000;
const breakers = new Map<string, { fails: number; openUntil: number }>();

export class SourceUnavailable extends Error {}

function guard(host: string) {
  const b = breakers.get(host);
  if (b && b.openUntil > Date.now()) throw new SourceUnavailable(`${host} is failing; skipped for now`);
}
function succeeded(host: string) {
  breakers.delete(host);
}
function failed(host: string) {
  const b = breakers.get(host) ?? { fails: 0, openUntil: 0 };
  b.fails++;
  if (b.fails >= FAIL_THRESHOLD) {
    b.openUntil = Date.now() + OPEN_MS;
    b.fails = FAIL_THRESHOLD - 1; // one more failure after the pause re-opens it
    log.warn({ host, openForMs: OPEN_MS }, 'source circuit open');
  }
  breakers.set(host, b);
}

// ---------------------------------------------------------------- requests

export type RequestOptions = {
  headers?: Record<string, string>;
  timeoutMs?: number;
  /** Tries in all, first included. GETs default to MAX_ATTEMPTS; anything else is never retried. */
  attempts?: number;
};

const retriable = (status: number) => status === 429 || status === 408 || status >= 500;

/**
 * GET `url` and return the body text. Network errors, timeouts, 408/429 and 5xx are retried with
 * jittered backoff (honouring a short Retry-After); 4xx is not. Throws once tries run out.
 */
export async function request(url: string, opts: RequestOptions = {}): Promise<string> {
  const host = new URL(url).host;
  guard(host);
  const attempts = Math.max(1, Math.min(opts.attempts ?? MAX_ATTEMPTS, MAX_ATTEMPTS));
  let lastError: Error = new Error(`${host} not reached`);
  for (let attempt = 0; attempt < attempts; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        headers: { 'user-agent': USER_AGENT, ...opts.headers },
        signal: AbortSignal.timeout(opts.timeoutMs ?? TIMEOUT_MS),
      });
    } catch (err) {
      // Timeout or connection failure.
      lastError = err as Error;
      if (attempt + 1 < attempts) await sleep(backoff(attempt));
      continue;
    }
    if (res.ok) {
      const text = await res.text();
      succeeded(host);
      return text;
    }
    // Drain the body so the connection can be reused.
    await res.body?.cancel().catch(() => {});
    lastError = new Error(`${host} returned ${res.status}`);
    if (!retriable(res.status)) {
      // The source answered; the request was wrong. Not the source's health.
      succeeded(host);
      throw lastError;
    }
    if (attempt + 1 < attempts) {
      const asked = Number(res.headers.get('retry-after')) * 1000;
      await sleep(Math.min(asked > 0 ? asked : backoff(attempt), MAX_BACKOFF_MS));
    }
  }
  failed(host);
  throw lastError;
}

export async function requestJson<T>(url: string, opts: RequestOptions = {}): Promise<T> {
  return JSON.parse(await request(url, { ...opts, headers: { accept: 'application/json', ...opts.headers } })) as T;
}

/**
 * Public sources rate-limit hard, and the app can ask for many stocks at once. So at most a few
 * of these bulk requests run together and the rest wait their turn (backpressure).
 */
const MAX_CONCURRENT = 3;
let running = 0;
const waiting: (() => void)[] = [];

async function inTurn<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= MAX_CONCURRENT) await new Promise<void>((r) => waiting.push(r));
  running++;
  try {
    return await fn();
  } finally {
    running--;
    waiting.shift()?.();
  }
}

export function getText(url: string, accept?: string): Promise<string> {
  return inTurn(() => request(url, { headers: accept ? { accept } : {} }));
}

export async function getJson<T>(url: string, accept = 'application/json'): Promise<T> {
  return JSON.parse(await getText(url, accept)) as T;
}

/** The last answer each source gave successfully, so one bad refresh never wipes what we already knew. */
const lastGood = new Map<string, unknown>();

/**
 * Memoizes `load` under `key` for `ttlMs`, in the shared cache. Concurrent callers share one request.
 * A failure is logged and answered with the last good value if there is one; with none, it is cached
 * as null for a minute so a down source isn't hammered, then retried.
 */
export function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T | null> {
  return shared<T | null>(`source:${key}`, (value) => (value === null ? 60 : ttlMs / 1000), async () => {
    try {
      const value = await load();
      if (value !== null) lastGood.set(key, value);
      return value;
    } catch (err) {
      log.warn({ key, err: (err as Error).message }, 'source failed; serving last good answer');
      return (lastGood.get(key) as T | undefined) ?? null;
    }
  });
}
