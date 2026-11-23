import { loadWatchlist } from '@/features/home/watchlist';

import { isBuyable, isMint, type OpenSquad, type Portfolio, type Stock, type User } from './api';
import { prefetch } from './cache';
import { viewNetwork, viewNetworkReady } from './network';
import { queries } from './queries';

/** How many stock pages to have ready. Each first look pulls filings and news from outside sources. */
const STOCK_PAGES = 24;
/** Stocks that also get their week, month and all-time charts. Each is several on-chain reads. */
const CHART_STOCKS = 8;
const SQUAD_PAGES = 20;
/** Don't start over if the last pass was this recent. */
const AGAIN_AFTER_MS = 2 * 60_000;

/**
 * What Home shows, fetched in the `now` lane while the splash and Face ID are still up, so Home is
 * filled the moment it appears.
 */
export function preloadHome(user: User) {
  // The balance for the network Home will show goes first; the other one follows in the idle lane.
  void viewNetworkReady.then(() => {
    const testnet = viewNetwork() === 'testnet';
    prefetch(testnet ? queries.testBalance() : queries.balance(), 'now');
    prefetch(testnet ? queries.balance() : queries.testBalance());
  });
  prefetch(queries.stocks(), 'now');
  prefetch(queries.openSquads(), 'now');
  if (user.handle) prefetch(queries.portfolio(user.handle), 'now');
}

let lastRun = 0;
let running = false;

/**
 * Fills the cache for every screen the person hasn't opened yet, most likely first. All of it runs
 * in the idle lane (see `request` in api.ts): anything they tap pauses it, and it picks up again
 * once that's done.
 */
export function preloadEverything() {
  if (running || Date.now() - lastRun < AGAIN_AFTER_MS) return;
  running = true;
  lastRun = Date.now();
  run()
    .catch((err) => console.warn('[preload] stopped early:', err))
    .finally(() => {
      running = false;
    });
}

async function run() {
  const [me, stocks = [], squads = [], people = []] = await Promise.all([
    prefetch(queries.me()),
    prefetch(queries.stocks()),
    prefetch(queries.openSquads()),
    prefetch(queries.recommended()),
    prefetch(queries.balance()),
    prefetch(queries.testBalance()),
  ]);
  const [own, watch] = await Promise.all([me?.handle ? prefetch(queries.portfolio(me.handle)) : undefined, loadWatchlist()]);

  const likely = likelyStocks(stocks, watch, own, squads);
  await Promise.all([
    // Squads are on Base only: a Solana mint has none to fetch.
    ...likely.flatMap((address) => [prefetch(queries.stockDetail(address)), ...(isMint(address) ? [] : [prefetch(queries.stockSquads(address))])]),
    ...squads.slice(0, SQUAD_PAGES).map((s) => prefetch(queries.squad(s.id))),
    ...people.flatMap((p) => (p.handle ? [prefetch(queries.portfolio(p.handle))] : [])),
  ]);

  // Last and smallest: the other chart ranges, for the stocks people care about most.
  const priced = new Set(stocks.filter((s) => s.price).map((s) => s.address));
  await Promise.all(
    likely
      .filter((a) => priced.has(a))
      .slice(0, CHART_STOCKS)
      .flatMap((address) => (['1W', '1M', 'ALL'] as const).map((range) => prefetch(queries.stockChart(address, range)))),
  );
}

/** Stock pages in the order someone is likely to open them. */
function likelyStocks(stocks: Stock[], watch: string[], own: Portfolio | undefined, squads: OpenSquad[]) {
  const hot = stocks
    .filter((s) => s.price && isBuyable(s))
    .sort((a, b) => Math.abs(b.price?.change24hPct ?? 0) - Math.abs(a.price?.change24hPct ?? 0))
    .slice(0, 5)
    .map((s) => s.address);
  const ordered = [
    ...watch,
    ...(own?.holdings.map((h) => h.stock) ?? []),
    ...hot,
    ...stocks.slice(0, 12).map((s) => s.address),
    ...squads.map((s) => s.stock.address),
    ...stocks.map((s) => s.address),
  ].map((a) => (isMint(a) ? a : a.toLowerCase())); // Solana mints are case-sensitive
  return [...new Set(ordered)].slice(0, STOCK_PAGES);
}
