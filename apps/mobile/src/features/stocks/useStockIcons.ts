import { useCallback, useMemo } from 'react';

import { useQuery } from '@/lib/cache';
import { queries } from '@/lib/queries';
import { testSymbolFor } from '@/lib/stockNames';

/**
 * Looks up a stock by token address. On the test network squads hold stand-in tokens with no icon or
 * name of their own, so those fall back to the real stock they stand for (matched by symbol).
 */
function useStockLookup() {
  const stocks = useQuery(queries.stocks()).data ?? null;
  return useMemo(() => {
    const byAddress = new Map((stocks ?? []).map((s) => [s.address.toLowerCase(), s]));
    const bySymbol = new Map((stocks ?? []).map((s) => [s.symbol, s]));
    return (address?: string | null) => {
      if (!address) return null;
      const a = address.toLowerCase();
      const direct = byAddress.get(a);
      if (direct) return direct;
      const symbol = testSymbolFor(a);
      return symbol ? (bySymbol.get(symbol) ?? bySymbol.get(`${symbol}c`) ?? null) : null;
    };
  }, [stocks]);
}

/** A stock's company icon (from Coinbase's Tokenized Stocks API) by its token address. */
export function useStockIcons() {
  const find = useStockLookup();
  return useCallback((address?: string | null) => find(address)?.icon ?? null, [find]);
}

/** A stock's company name by its token address. */
export function useStockCompany() {
  const find = useStockLookup();
  return useCallback((address?: string | null) => find(address)?.name ?? null, [find]);
}
