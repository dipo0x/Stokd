'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Skel } from '@/components/ui';
import { api } from '@/lib/api';

/**
 * "Stocks" opens a stock, not a list: a random one you can buy. The stock page carries the full list (search,
 * Buyable / All, Open now / Paused and filters) down its left side. Buying pauses for every stock at once over
 * weekends and market holidays, so while it's paused this still lands on a buyable stock, never a watch-only one.
 */
export default function Stocks() {
  const router = useRouter();
  const stocks = useQuery({ queryKey: ['stocks'], queryFn: api.stocks });

  useEffect(() => {
    const list = stocks.data;
    if (!list?.length) return;
    const buyable = list.filter((s) => s.buyable);
    // Prefer ones with a price, so the page opens on something live.
    const priced = buyable.filter((s) => s.price || s.market?.priceUsd);
    const pool = priced.length ? priced : buyable.length ? buyable : list;
    router.replace(`/stocks/${pool[Math.floor(Math.random() * pool.length)]!.address}`);
  }, [stocks.data, router]);

  return <div style={{ padding: 18 }}><Skel h={420} /></div>;
}
