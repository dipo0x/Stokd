/** Shared plumbing for the public market-data sources: one user agent, a timeout, and a TTL cache. */
import { shared } from '../cache.js';


// Generic client name: no personal contact details go to third-party services.
const USER_AGENT = 'Stokd/0.1 (market data client)';
const TIMEOUT_MS = 12_000;

/**
 * Public sources rate-limit hard, and the app can ask for many stocks at once. So at most a few
 * requests run together, the rest wait their turn, and a 429 or 5xx is retried after the pause the
 * source asks for.
 */
const MAX_CONCURRENT = 3;
let running = 0;
const waiting: (() => void)[] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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
  return inTurn(async () => {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(url, {
        headers: { 'user-agent': USER_AGENT, ...(accept && { accept }) },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.ok) return res.text();
      if ((res.status === 429 || res.status >= 500) && attempt < 2) {
        const asked = Number(res.headers.get('retry-after')) * 1000;
        await sleep(Math.min(asked || 1_500 * (attempt + 1), 6_000));
        continue;
      }
      throw new Error(`${new URL(url).host} returned ${res.status}`);
    }
  });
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
      console.warn(`[source] ${key} failed: ${(err as Error).message}`);
      return (lastGood.get(key) as T | undefined) ?? null;
    }
  });
}
