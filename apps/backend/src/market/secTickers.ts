import { cached, getJson } from './fetch.js';

type Entry = { cik_str: number; ticker: string };

/** The SEC's own ticker list, keyed by upper-case ticker. A plain object: the cache stores JSON. */
async function tickers(): Promise<Record<string, string> | null> {
  return cached('sec:tickers', 24 * 60 * 60_000, async () => {
    const all = await getJson<Record<string, Entry>>('https://www.sec.gov/files/company_tickers.json');
    const out: Record<string, string> = {};
    for (const e of Object.values(all)) out[e.ticker.toUpperCase()] = String(e.cik_str).padStart(10, '0');
    return out;
  });
}

/**
 * The map is ~10k entries: keep the parsed copy in this process for an hour instead of pulling it out
 * of Redis and JSON-parsing it again on every lookup, which would block the event loop on each request.
 */
let memo: { at: number; map: Promise<Record<string, string> | null> } | null = null;

/** SEC Central Index Key for a ticker, for companies the profile source gave no CIK for. */
export async function cikByTicker(ticker: string): Promise<string | null> {
  if (!memo || Date.now() - memo.at > 60 * 60_000) {
    const map = tickers();
    memo = { at: Date.now(), map };
    // A failed or empty load is not kept, so the next call tries again.
    map.then((m) => m === null && (memo = null), () => (memo = null));
  }
  return (await memo.map)?.[ticker.toUpperCase()] ?? null;
}
