import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { fetchConfig } from '@/lib/api';
import { useQuery } from '@/lib/cache';
import { queries } from '@/lib/queries';
import { squadUsdcBalance } from '@/lib/squadChain';
import { walletAddress } from '@/lib/wallet';

/**
 * Which network the app shows balances for. "mainnet" is real USDC on Base; "testnet" is the faucet
 * USDC on Base Sepolia that squads use while testing. It only changes what the app reads and shows.
 */
export type ViewNetwork = 'mainnet' | 'testnet';

const KEY = 'stokd.viewNetwork';
let current: ViewNetwork = 'mainnet';
let started = false;
const listeners = new Set<() => void>();

async function load() {
  if (started) return;
  started = true;
  try {
    const saved = await AsyncStorage.getItem(KEY);
    if (saved === 'testnet' || saved === 'mainnet') {
      current = saved;
      listeners.forEach((l) => l());
    }
  } catch {
    // Mainnet stands.
  }
}

export function setViewNetwork(next: ViewNetwork) {
  current = next;
  AsyncStorage.setItem(KEY, next).catch(() => {});
  listeners.forEach((l) => l());
}

export function useViewNetwork(): ViewNetwork {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      void load();
      return () => listeners.delete(cb);
    },
    () => current,
  );
}

/** The wallet's test-network USDC, or null when it can't be read (the caller keeps the last value). */
async function testBalance(): Promise<bigint | null> {
  try {
    const [cfg, address] = await Promise.all([fetchConfig(), walletAddress()]);
    return await squadUsdcBalance(cfg, address);
  } catch {
    return null;
  }
}

/** The wallet's cash (USDC base units) on whichever network is selected. Null while loading. */
export function useCash() {
  const network = useViewNetwork();
  const main = useQuery(queries.balance());
  const [test, setTest] = useState<bigint | null>(null);

  const loadTest = useCallback(async () => {
    const balance = await testBalance();
    if (balance !== null) setTest(balance);
  }, []);

  useEffect(() => {
    if (network !== 'testnet') return;
    let live = true;
    testBalance().then((balance) => {
      if (live && balance !== null) setTest(balance);
    });
    return () => {
      live = false;
    };
  }, [network]);

  // New money shows up on its own: check again every few seconds while the app is open, and the moment
  // the person comes back to it.
  const mainRefresh = useRef(main.refresh);
  useLayoutEffect(() => {
    mainRefresh.current = main.refresh;
  });
  useEffect(() => {
    const check = () => {
      if (AppState.currentState !== 'active') return;
      if (network === 'testnet') void loadTest();
      else void mainRefresh.current();
    };
    const timer = setInterval(check, 6000);
    const sub = AppState.addEventListener('change', (state) => state === 'active' && check());
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [network, loadTest]);

  const cash = network === 'testnet' ? test : main.data != null ? BigInt(main.data) : null;
  const refresh = async () => {
    await Promise.all([main.refresh(), network === 'testnet' ? loadTest() : Promise.resolve()]);
  };
  return { network, cash, refresh };
}
