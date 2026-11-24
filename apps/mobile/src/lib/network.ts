import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { useQuery } from '@/lib/cache';
import { queries } from '@/lib/queries';

/**
 * Which network the app shows balances for. "mainnet" is real USDC on Base; "testnet" is the faucet
 * USDC on Base Sepolia that squads use while testing. It only changes what the app reads and shows.
 */
export type ViewNetwork = 'mainnet' | 'testnet';

const KEY = 'stokd.viewNetwork';
let current: ViewNetwork = 'mainnet';
const listeners = new Set<() => void>();

/**
 * The saved choice, read once at launch. The root layout waits for it (with the cache) before the first
 * frame, so Home never flashes the other network's balance while this loads.
 */
export const viewNetworkReady: Promise<void> = (async () => {
  try {
    const saved = await AsyncStorage.getItem(KEY);
    if (saved === 'testnet' || saved === 'mainnet') {
      current = saved;
      listeners.forEach((l) => l());
    }
  } catch {
    // Mainnet stands.
  }
})();

/** The selected network right now (after `viewNetworkReady`), for code outside React such as the preloader. */
export const viewNetwork = () => current;

export function setViewNetwork(next: ViewNetwork) {
  current = next;
  AsyncStorage.setItem(KEY, next).catch(() => {});
  listeners.forEach((l) => l());
}

export function useViewNetwork(): ViewNetwork {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
  );
}

/**
 * The wallet's cash (USDC base units) on whichever network is selected. Both networks' balances are
 * cached and saved on the phone, so this is the last known balance from the first frame, refreshed
 * underneath. Null only on the very first run, before anything was ever read.
 */
export function useCash() {
  const network = useViewNetwork();
  const testnet = network === 'testnet';
  const main = useQuery(testnet ? null : queries.balance());
  const test = useQuery(testnet ? queries.testBalance() : null);
  const active = testnet ? test : main;

  // New money shows up on its own: check again every few seconds while the app is open, and the moment
  // the person comes back to it.
  const refreshActive = useRef(active.refresh);
  useLayoutEffect(() => {
    refreshActive.current = active.refresh;
  });
  useEffect(() => {
    const check = () => {
      if (AppState.currentState === 'active') void refreshActive.current();
    };
    const timer = setInterval(check, 6000);
    const sub = AppState.addEventListener('change', (state) => state === 'active' && check());
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [network]);

  const cash = active.data != null ? BigInt(active.data as string) : null;
  return { network, cash, refresh: () => active.refresh() };
}
