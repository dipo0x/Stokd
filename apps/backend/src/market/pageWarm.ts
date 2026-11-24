/**
 * Keeps every stock's page in the shared cache, so nobody is the first to open a stock and wait on outside
 * sources (company facts, financials, news, prices). Base stocks were mostly warm already because people open
 * them; this does the same for all of them: every Coinbase-listed stock and every xStock on Solana.
 *
 * One page at a time with a pause between, so the sources behind a page (SEC, news, Nasdaq) see a trickle,
 * not a burst. A full round every 30 minutes keeps each page well inside its hour in the cache (cache.ts), and
 * a page already fresh is answered from the cache without loading anything. Pages people open meanwhile go
 * through the same cache, so the two never load the same page twice.
 */
import { shared } from '../cache.js';
import { stockDetail } from '../routes/market.js';
import { buildStockList, STOCKS_KEY, STOCKS_TTL } from '../routes/squads.js';
import { xstockDetail } from '../xstocks/detail.js';
import { listXStocks } from '../xstocks/index.js';

const ROUND_MS = 30 * 60_000;
/** Between two pages: about 7 minutes for 415 stocks, a gentle pace for every source behind them. */
const PAUSE_MS = 1_000;
/** Give the stock list, the Nasdaq sweep and the route scan a head start after a restart. */
const FIRST_AFTER_MS = 45_000;

type Log = { info: (o: object, m: string) => void; warn: (o: object, m: string) => void };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function keepStockPagesWarm(logger: Log): () => void {
  let stopped = false;
  let busy = false;

  const round = async () => {
    if (busy || stopped) return;
    busy = true;
    const started = Date.now();
    let ok = 0;
    let failed = 0;
    try {
      const { stocks } = await shared(STOCKS_KEY, STOCKS_TTL, buildStockList);
      // The ones people can buy first: they're the likeliest to be opened.
      const onBase = (s: (typeof stocks)[number]) => Number('state' in s && s.state === 'base');
      const ordered = [...stocks].sort((a, b) => onBase(b) - onBase(a));
      const mints = await listXStocks()
        .then((xs) => xs.map((x) => x.mint))
        .catch(() => [] as string[]);
      const pages: (() => Promise<unknown>)[] = [
        // The list also carries Solana-only stocks, keyed by their mint: those pages are the xStock ones.
        ...ordered.map((s) => () => (s.address.startsWith('0x') ? stockDetail(s.address) : xstockDetail(s.address))),
        ...mints.filter((m) => !stocks.some((s) => s.address === m)).map((m) => () => xstockDetail(m)),
      ];
      for (const load of pages) {
        if (stopped) break;
        try {
          await load();
          ok++;
        } catch {
          failed++;
        }
        await sleep(PAUSE_MS);
      }
      logger.info({ ok, failed, ms: Date.now() - started }, 'stock pages kept warm');
    } catch (err) {
      logger.warn({ err: (err as Error).message }, 'stock page warm-up failed');
    } finally {
      busy = false;
    }
  };

  const first = setTimeout(() => void round(), FIRST_AFTER_MS);
  first.unref();
  const timer = setInterval(() => void round(), ROUND_MS);
  timer.unref();
  return () => {
    stopped = true;
    clearTimeout(first);
    clearInterval(timer);
  };
}
