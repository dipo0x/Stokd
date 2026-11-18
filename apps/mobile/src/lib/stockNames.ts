import { useEffect, useSyncExternalStore } from 'react';

import { fetchConfig } from '@/lib/api';

// On the test network squads trade stand-in tokens the stock index has never heard of, so their symbol
// comes back empty. The server's config says which symbol each stand-in stands for; keep that here.
const bySymbolAddress = new Map<string, string>();
let version = 0;
let started = false;
const listeners = new Set<() => void>();

/** The symbol for a stand-in token address, or null. */
export const testSymbolFor = (address: string) => bySymbolAddress.get(address.toLowerCase()) ?? null;

/** Loads the stand-in symbols once and re-renders anything that called this hook when they arrive. */
export function useStockNames() {
  useEffect(() => {
    if (started) return;
    started = true;
    fetchConfig()
      .then((cfg) => {
        for (const [symbol, address] of Object.entries(cfg.testStocks ?? {})) bySymbolAddress.set(address.toLowerCase(), symbol);
        version += 1;
        listeners.forEach((l) => l());
      })
      .catch(() => {
        started = false;
      });
  }, []);
  useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => version,
  );
}
