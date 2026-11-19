'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Stock } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { price, signedPct, tickerOf, tone } from './fmt';
import { SIcon } from './icons';
import { Sparkline } from './Sparkline';
import { logoSrc } from '@/lib/logo';

type Filter = 'base' | 'all';

/** Every stock as a market row; the open one is highlighted. Tradable-on-Base first by default. */
export function MarketList({ stocks, loading, current }: { stocks: Stock[] | undefined; loading: boolean; current: string }) {
  const t = useT();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('base');
  const onRef = useRef<HTMLAnchorElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const tradable = (stocks ?? []).filter((s) => s.market);
  // Fall back to every stock if the list carries no market data.
  const useAll = filter === 'all' || tradable.length === 0;

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (useAll ? stocks ?? [] : tradable)
      .filter((s) => !needle || `${s.symbol} ${s.name}`.toLowerCase().includes(needle))
      .sort((a, b) => (b.market?.liquidityUsd ?? 0) - (a.market?.liquidityUsd ?? 0) || a.symbol.localeCompare(b.symbol));
  }, [stocks, tradable, useAll, q]);

  // A stock with no Base pool isn't in the "On Base" list, so open on All for it.
  const currentTradable = !!stocks?.find((s) => s.address.toLowerCase() === current.toLowerCase())?.market;
  useEffect(() => {
    if (stocks && !currentTradable) setFilter('all');
  }, [stocks, currentTradable]);

  // Bring the open stock into view inside the list only; never scroll the page.
  useEffect(() => {
    const row = onRef.current;
    const box = listRef.current;
    if (!row || !box) return;
    const top = row.offsetTop - box.offsetTop;
    if (top < box.scrollTop || top + row.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = top - box.clientHeight / 2 + row.offsetHeight / 2;
  }, [current, stocks, useAll]);

  return (
    <aside className="tm-card tm-markets" aria-label={t('stock.market.markets')}>
      <div className="tm-markets-head">
        <div className="tm-search">
          <SIcon name="search" size={15} />
          <input placeholder={t('stock.market.search')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('stock.market.search')} />
        </div>
        <div className="tm-seg sm full">
          <button className={!useAll ? 'on' : ''} onClick={() => setFilter('base')}>{t('stock.market.onBase')} <span className="num">{tradable.length || ''}</span></button>
          <button className={useAll ? 'on' : ''} onClick={() => setFilter('all')}>{t('stock.market.all')} <span className="num">{stocks?.length ?? ''}</span></button>
        </div>
        <div className="tm-markets-cols"><span>{t('stock.market.market')}</span><span>{t('stock.market.priceChange')}</span></div>
      </div>
      <div className="tm-markets-list" ref={listRef}>
        {loading && Array.from({ length: 9 }, (_, i) => <div key={i} className="skel" style={{ height: 44, margin: '6px 10px', borderRadius: 10 }} />)}
        {list.map((s) => {
          const on = s.address.toLowerCase() === current.toLowerCase();
          // Chainlink NAV when the stock has a feed; otherwise the price in its Base pool.
          const nav = s.price ? Number(s.price.value) : (s.market?.priceUsd ?? null);
          const ch = s.price ? s.price.change24hPct : (s.market?.change24hPct ?? null);
          return (
            <Link key={s.address} ref={on ? onRef : undefined} href={`/stocks/${s.address}`} className={`tm-mrow ${on ? 'on' : ''}`} aria-current={on ? 'page' : undefined}>
              <div className="tm-mlogo">{s.icon ? <img src={logoSrc(s.icon)} alt="" /> : tickerOf(s.symbol).slice(0, 3)}</div>
              <div className="tm-mname">
                <div className="t">{tickerOf(s.symbol)}{s.market && <i className="tm-onbase" title={t('stock.market.tradesOnBase')} />}</div>
                <div className="s">{s.name}</div>
              </div>
              <Sparkline data={s.price?.spark} up={(ch ?? 0) >= 0} w={44} h={18} />
              <div className="tm-mprice num">
                <div>{price(nav)}</div>
                <div className={tone(ch)}>{signedPct(ch)}</div>
              </div>
            </Link>
          );
        })}
        {!loading && list.length === 0 && <div className="tm-empty sm">{t('stock.market.noMatch', { q })}</div>}
      </div>
    </aside>
  );
}
