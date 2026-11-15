import { useCallback, useMemo } from 'react';

import { useQuery } from '@/lib/cache';
import { queries } from '@/lib/queries';

/** Looks up a stock's company icon (from Coinbase's Tokenized Stocks API) by its token address. */
export function useStockIcons() {
  const stocks = useQuery(queries.stocks()).data ?? null;
  const map = useMemo(() => new Map((stocks ?? []).map((s) => [s.address.toLowerCase(), s.icon])), [stocks]);
  return useCallback((address?: string | null) => (address ? (map.get(address.toLowerCase()) ?? null) : null), [map]);
}
