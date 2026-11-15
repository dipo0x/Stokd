import type { ActivityItem } from './types';

/**
 * TODO(api): replace with `useQuery(queries.activity())` once GET /v1/me/activity exists. It should
 * return the signed-in wallet's squad fills, boost unlocks, deposits and refunds, newest first, as
 * ActivityItem[]. Until then the feed is honestly empty rather than invented.
 */
export function useActivity(): { items: ActivityItem[] | null; refresh: () => Promise<void> } {
  return { items: [], refresh: async () => {} };
}
