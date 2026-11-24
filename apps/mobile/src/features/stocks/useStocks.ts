import { useCallback, useEffect, useMemo, useState } from 'react';

import { loadWatchlist, saveWatchlist } from '@/features/home/watchlist';
import { isBuyable, type Stock } from '@/lib/api';
import { useQuery } from '@/lib/cache';
import type { Key } from '@/lib/i18n';
import { queries } from '@/lib/queries';

export const FILTERS = ['All', 'Buyable', 'With squads', 'Gainers', 'Losers', 'Watchlist', 'Most stacked'] as const;
export type StockFilter = (typeof FILTERS)[number];
/** What each filter chip says on screen. */
export const FILTER_LABELS: Record<StockFilter, Key> = {
  All: 'stocks.filter.all',
  Buyable: 'stocks.filter.buyable',
  'With squads': 'stocks.filter.withSquads',
  Gainers: 'stocks.filter.gainers',
  Losers: 'stocks.filter.losers',
  Watchlist: 'stocks.filter.watchlist',
  'Most stacked': 'stocks.filter.mostStacked',
};

/** How deep the market it's bought in is: its Base pool, or its xStock's on Solana. */
const depth = (s: Stock) => s.market?.liquidityUsd ?? s.xstock?.liquidityUsd ?? 0;

/** The stock list with the user's watchlist and the filter chips applied. */
export function useStocks() {
  const query = useQuery(queries.stocks());
  const error = !!query.error;
  const stocks = query.data ?? (error ? [] : null);
  const load = query.refresh;
  const [watch, setWatch] = useState<string[]>([]);
  const [filter, setFilter] = useState<StockFilter>('All');

  useEffect(() => {
    loadWatchlist().then(setWatch);
  }, []);

  const toggleWatch = useCallback((address: string) => {
    setWatch((prev) => {
      const next = prev.includes(address) ? prev.filter((a) => a !== address) : [...prev, address];
      saveWatchlist(next);
      return next;
    });
  }, []);

  const visible = useMemo(() => {
    const all = stocks ?? [];
    // Within any list, stocks you can buy (on Base or Solana) come before watch-only ones.
    const buyable = (a: Stock, b: Stock) => Number(isBuyable(b)) - Number(isBuyable(a));
    switch (filter) {
      // Everything you can buy right now, deepest market first, whichever chain it's on.
      case 'Buyable':
        return all.filter(isBuyable).sort((a, b) => depth(b) - depth(a));
      case 'With squads':
        return all.filter((s) => s.openSquads > 0).sort((a, b) => buyable(a, b) || b.openSquads - a.openSquads);
      case 'Most stacked':
        return [...all].sort((a, b) => buyable(a, b) || (BigInt(b.stacked) > BigInt(a.stacked) ? 1 : BigInt(b.stacked) < BigInt(a.stacked) ? -1 : 0));
      // Today's real moves: these lists reshuffle as prices change.
      case 'Gainers':
        return all
          .filter((s) => (s.price?.change24hPct ?? 0) > 0)
          .sort((a, b) => buyable(a, b) || b.price!.change24hPct! - a.price!.change24hPct!);
      case 'Losers':
        return all
          .filter((s) => (s.price?.change24hPct ?? 0) < 0)
          .sort((a, b) => buyable(a, b) || a.price!.change24hPct! - b.price!.change24hPct!);
      case 'Watchlist':
        return all.filter((s) => watch.includes(s.address)).sort(buyable);
      // Stocks you can buy first, deepest market first; the watch-only ones keep their order after.
      default:
        return [...all].sort((a, b) => buyable(a, b) || depth(b) - depth(a));
    }
  }, [stocks, filter, watch]);

  return { stocks, visible, error, load, watch, toggleWatch, filter, setFilter };
}
