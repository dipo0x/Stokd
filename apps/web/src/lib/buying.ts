'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from './api';

/**
 * Whether Stokd is taking buys right now. It stops over every weekend and US market holiday, for every stock at
 * once, so the answer is the same everywhere. Trade cards ask this first: a stock that can't be bought isn't
 * priced, and the list can group stocks by it. Selling is never paused. A server without the endpoint reads as
 * "open", and the quote then says so itself.
 */
export function useBuying() {
  const q = useQuery({ queryKey: ['buying'], queryFn: api.buying, staleTime: 60_000, refetchInterval: 5 * 60_000, retry: false });
  return { paused: !!q.data?.buyingPaused, resumesAt: q.data?.buyingResumesAt ?? null };
}
