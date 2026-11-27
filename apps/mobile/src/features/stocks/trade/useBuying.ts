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
