/** Shared plumbing for the public market-data sources: one user agent, a timeout, and a TTL cache. */
import { shared } from '../cache.js';


// Generic client name: no personal contact details go to third-party services.
const USER_AGENT = 'Stokd/0.1 (market data client)';
const TIMEOUT_MS = 12_000;

export async function getText(url: string, accept?: string): Promise<string> {
  const res = await fetch(url, {
    headers: { 'user-agent': USER_AGENT, ...(accept && { accept }) },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`${new URL(url).host} returned ${res.status}`);
  return res.text();
}

export async function getJson<T>(url: string, accept = 'application/json'): Promise<T> {
  return JSON.parse(await getText(url, accept)) as T;
}

/**
 * Memoizes `load` under `key` for `ttlMs`, in the shared cache. Concurrent callers share one request;
 * a failure is cached as null for a minute so a down source isn't hammered, then retried.
 */
export function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T | null> {
  return shared<T | null>(`source:${key}`, (value) => (value === null ? 60 : ttlMs / 1000), () => load().catch(() => null));
}
