import { useQuery } from '@/lib/cache';
import { useViewNetwork } from '@/lib/network';
import { queries } from '@/lib/queries';

import type { ActivityItem } from './types';

/** The wallet's real history on whichever network is selected: money in, seats, fills and refunds. */
export function useActivity(): { items: ActivityItem[] | null; refresh: () => Promise<void>; error: boolean } {
  const network = useViewNetwork();
  const q = useQuery(queries.activity(network));
  return { items: q.data ?? (q.error ? [] : null), refresh: async () => void (await q.refresh()), error: !!q.error };
}
