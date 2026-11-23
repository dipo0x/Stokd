'use client';

import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { isMint } from './fmt';

/**
 * Every read the stock page makes, keyed so the rest of the app shares the cache. Detail and chart take a Solana
 * mint too; the market, holders, boosts and squads endpoints only know 0x tokens on Base, so a mint skips them.
 */
export function useStockQueries(address: string) {
  const onBase = !isMint(address);
  const detail = useQuery({ queryKey: ['stock', address], queryFn: () => api.stockDetail(address), staleTime: 60_000 });
  const market = useQuery({ queryKey: ['market', address], queryFn: () => api.market(address), enabled: onBase, refetchInterval: 60_000 });
  const stocks = useQuery({ queryKey: ['stocks'], queryFn: api.stocks });
  const holders = useQuery({ queryKey: ['holders', address], queryFn: () => api.holders(address), enabled: onBase, staleTime: 60_000 });
  const boosts = useQuery({ queryKey: ['boosts', address], queryFn: () => api.boosts(address), enabled: onBase });
  const squads = useQuery({ queryKey: ['squads', 'stock', address], queryFn: () => api.squads(`status=open&stock=${address}&limit=50`), enabled: onBase, refetchInterval: 30_000 });
  return { detail, market, stocks, holders, boosts, squads };
}

/** Minute prices from the Base pool, polled every few seconds while the tab is visible. */
export function useLive(address: string, enabled: boolean) {
  const q = useQuery({
    queryKey: ['live', address],
    queryFn: ({ signal }) => api.live(address, signal),
    enabled,
    refetchInterval: 4_000,
    staleTime: 3_000,
  });
  const price = q.data?.price ?? q.data?.points?.at(-1)?.v ?? null;
  // A brief up/down flash whenever the price moves.
  const prev = useRef<number | null>(null);
  const [tick, setTick] = useState<'up' | 'down' | null>(null);
  useEffect(() => {
    if (price == null) return;
    const before = prev.current;
    prev.current = price;
    if (before == null || before === price) return;
    setTick(price > before ? 'up' : 'down');
    const t = setTimeout(() => setTick(null), 800);
    return () => clearTimeout(t);
  }, [price]);
  return { points: q.data?.points ?? null, price, tick, loading: q.isLoading && enabled, dex: q.data?.dex ?? null };
}

/** Everyone's latest buys and sells on Base, newest first. */
export function useTrades(address: string, enabled: boolean) {
  return useQuery({
    queryKey: ['trades', address],
    queryFn: ({ signal }) => api.trades(address, signal),
    enabled,
    refetchInterval: 6_000,
  });
}

/** The signed-in wallet's USDC and this stock, live from Base. */
export function useWalletFor(address: string, enabled: boolean) {
  return useQuery({ queryKey: ['wallet', address], queryFn: () => api.walletFor(address), enabled, refetchInterval: 20_000 });
}

const VIEWER_KEY = 'stokd:viewer-id';
function viewerId() {
  let id: string | null = null;
  try {
    id = localStorage.getItem(VIEWER_KEY);
  } catch {}
  if (!id) {
    id = `w-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
    try {
      localStorage.setItem(VIEWER_KEY, id);
    } catch {}
  }
  return id;
}

/** How many people have this stock open right now, including you (same count the app shows). 0x tokens only. */
export function useWatching(address: string) {
  const [watching, setWatching] = useState<number | null>(null);
  useEffect(() => {
    if (isMint(address)) return;
    let alive = true;
    const id = viewerId();
    const beat = () => {
      if (document.visibilityState !== 'visible') return;
      api.presence(address, id).then((r) => alive && setWatching(r.watching)).catch(() => {});
    };
    beat();
    const t = setInterval(beat, 20_000);
    return () => {
      alive = false;
      clearInterval(t);
      setWatching(null);
      api.presence(address, id, true).catch(() => {});
    };
  }, [address]);
  return watching;
}

/** A clock that ticks once a second, for "12s ago" labels. */
export function useNow(every = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(t);
  }, [every]);
  return now;
}
