import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';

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

/** The wallet's cash (USDC base units) on whichever network is selected. Null while loading. */
export function useCash() {
  const network = useViewNetwork();
  const main = useQuery(queries.balance());
  const [test, setTest] = useState<bigint | null>(null);

  const loadTest = useCallback(async () => {
    try {
      const [cfg, address] = await Promise.all([fetchConfig(), walletAddress()]);
      setTest(await squadUsdcBalance(cfg, address));
    } catch {
      // Keeps the last value.
    }
  }, []);

  useEffect(() => {
    if (network === 'testnet') void loadTest();
  }, [network, loadTest]);

  const cash = network === 'testnet' ? test : main.data != null ? BigInt(main.data) : null;
  const refresh = async () => {
    await Promise.all([main.refresh(), network === 'testnet' ? loadTest() : Promise.resolve()]);
  };
  return { network, cash, refresh };
}
