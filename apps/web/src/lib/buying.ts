'use client';

import { useQuery } from '@tanstack/react-query';
import { api, type BuyingPause } from './api';

const FIVE_MIN = 5 * 60_000;

/**
 * One shared answer from /v1/buying: whether buying is paused, and where US shares are in their week. It's
 * asked again just after the market session changes (pre-market to regular hours, say), so the label by the
 * price turns over on time, and at least every five minutes.
 */
function useBuyingQuery() {
  return useQuery<BuyingPause>({
    queryKey: ['buying'],
    queryFn: api.buying,
    staleTime: 60_000,
    retry: false,
    refetchInterval: (q) => {
      const ends = q.state.data?.market?.endsAt;
      const wait = ends ? Date.parse(ends) - Date.now() + 2_000 : FIVE_MIN;
      return Math.min(FIVE_MIN, Math.max(5_000, wait));
    },
  });
}

/**
 * Whether Stokd is taking buys right now. It stops over every weekend and US market holiday, for every stock at
 * once, so the answer is the same everywhere. Trade cards ask this first: a stock that can't be bought isn't
 * priced, and the list can group stocks by it. Selling is never paused. A server without the endpoint reads as
 * "open", and the quote then says so itself.
 */
export function useBuying() {
  const q = useBuyingQuery();
  return { paused: !!q.data?.buyingPaused, resumesAt: q.data?.buyingResumesAt ?? null };
}

/** Where US shares are in their week (regular, pre, after, overnight, weekend, holiday), or null before the server says. */
export function useMarketSession() {
  return useBuyingQuery().data?.market ?? null;
}
