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

/** SEC Central Index Key for a ticker, for companies the profile source gave no CIK for. */
export async function cikByTicker(ticker: string): Promise<string | null> {
  return (await tickers())?.[ticker.toUpperCase()] ?? null;
}
