import { useEffect } from 'react';

import { useQuery } from '@/lib/cache';
import { queries } from '@/lib/queries';
import { useNow } from '@/lib/useNow';

/**
 * Whether Stokd is taking buys right now. It stops over every weekend and US market holiday, for every stock
 * at once, so trade sheets ask this first and don't price an order that can't be placed. The answer is saved
 * on the phone, so one whose resume time has passed is treated as open until the fresh answer lands.
 */
export function useBuying() {
  const d = useQuery(queries.buying()).data;
  const now = useNow();
  const paused = !!d?.buyingPaused && (!d.buyingResumesAt || Date.parse(d.buyingResumesAt) > now);
  return { paused, resumesAt: d?.buyingResumesAt ?? null };
}

/**
 * Where US shares are in their week (regular, pre, after, overnight, weekend, holiday), from the same answer as
 * useBuying. Once the saved session's end time passes it asks again, so the label by the price turns over on
 * time; until the fresh answer lands it shows nothing rather than a session that has ended.
 */
export function useMarketSession() {
  const q = useQuery(queries.buying());
  const now = useNow(30_000);
  const m = q.data?.market ?? null;
  const ended = !!m?.endsAt && Date.parse(m.endsAt) <= now;
  const { refresh } = q;
  useEffect(() => {
    if (ended) void refresh();
  }, [ended, refresh]);
  return ended ? null : m;
}
