'use client';

import Link from 'next/link';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { StateTag } from '@/components/StateTag';
import type { Stock } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { price, resumeTime, signedPct, tickerOf, tone } from './fmt';
import { SIcon } from './icons';
import { Sparkline } from './Sparkline';
import { PriceSourceTag } from './PriceSourceTag';
import { logoSrc } from '@/lib/logo';
import { useBuying } from '@/lib/buying';

type Filter = 'buyable' | 'all';
type Group = 'open' | 'paused' | 'watch';

/** How deep a stock's market is, wherever it's bought: its Base pool, else its xStock on Solana. */
const depth = (s: Stock) => s.market?.liquidityUsd ?? s.xstock?.liquidityUsd ?? 0;

/** Every stock as a market row; the open one is highlighted. Buyable ones first by default. */
export function MarketList({ stocks, loading, current }: { stocks: Stock[] | undefined; loading: boolean; current: string }) {
  const t = useT();
  const buying = useBuying();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('buyable');
  const onRef = useRef<HTMLAnchorElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const buyable = (stocks ?? []).filter((s) => s.buyable);
  // Fall back to every stock if the list carries no market data.
  const useAll = filter === 'all' || buyable.length === 0;

  /** Where a stock sits: buyable right now, buyable but paused (the weekend and market holiday pause covers every stock), or watch only. */
  const groupOf = (s: Stock): Group => (!s.buyable ? 'watch' : buying.paused ? 'paused' : 'open');

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (useAll ? stocks ?? [] : buyable)
      .filter((s) => !needle || `${s.symbol} ${s.name}`.toLowerCase().includes(needle))
      .sort((a, b) => Number(b.buyable) - Number(a.buyable) || depth(b) - depth(a) || a.symbol.localeCompare(b.symbol));
  }, [stocks, buyable, useAll, q]);

  // A watch-only stock isn't in the Buyable list, so open on All for it.
  const currentBuyable = !!stocks?.find((s) => s.address.toLowerCase() === current.toLowerCase())?.buyable;
  useEffect(() => {
    if (stocks && !currentBuyable) setFilter('all');
  }, [stocks, currentBuyable]);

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
          <button className={!useAll ? 'on' : ''} onClick={() => setFilter('buyable')}>{t('stock.market.buyable')} <span className="num">{buyable.length || ''}</span></button>
          <button className={useAll ? 'on' : ''} onClick={() => setFilter('all')}>{t('stock.market.all')} <span className="num">{stocks?.length ?? ''}</span></button>
        </div>
        <div className="tm-markets-cols"><span>{t('stock.market.market')}</span><span>{t('stock.market.priceChange')}</span></div>
      </div>
      <div className="tm-markets-list" ref={listRef}>
        {loading && Array.from({ length: 9 }, (_, i) => <div key={i} className="skel" style={{ height: 44, margin: '6px 10px', borderRadius: 10 }} />)}
        {list.map((s, i) => {
          const group = groupOf(s);
          const heading = i === 0 || groupOf(list[i - 1]) !== group;
          const on = s.address.toLowerCase() === current.toLowerCase();
          // The listed price (Chainlink NAV, or the xStock's market price); otherwise the price in its Base pool.
          const nav = s.price ? Number(s.price.value) : (s.market?.priceUsd ?? null);
          const ch = s.price ? s.price.change24hPct : (s.market?.change24hPct ?? null);
          return (
            <Fragment key={s.address}>
            {heading && (
              <div className={`tm-msect ${group}`}>
                {group === 'open' ? t('stock.market.openNow') : group === 'paused' ? t('stock.market.pausedUntil', { when: resumeTime(buying.resumesAt) }) : t('stock.market.watchOnly')}
              </div>
            )}
            <Link ref={on ? onRef : undefined} href={`/stocks/${s.address}`} className={`tm-mrow ${on ? 'on' : ''}`} aria-current={on ? 'page' : undefined}>
              <div className="tm-mlogo">{s.icon ? <img src={logoSrc(s.icon)} alt="" /> : tickerOf(s.symbol).slice(0, 3)}</div>
              <div className="tm-mname">
                <div className="t">{tickerOf(s.symbol)}<StateTag state={s.state} /></div>
                <div className="s">{s.name}</div>
              </div>
              <Sparkline data={s.price?.spark} up={(ch ?? 0) >= 0} w={44} h={18} />
              <div className="tm-mprice num">
                <div>{price(nav)}</div>
                <div className={tone(ch)}>{signedPct(ch)}</div>
                {s.price && <PriceSourceTag price={s.price} notIssued={s.state === 'not_issued'} style={{ display: 'block', fontSize: 10, maxWidth: 110, overflow: 'hidden', textOverflow: 'ellipsis' }} />}
              </div>
            </Link>
            </Fragment>
          );
        })}
        {!loading && list.length === 0 && <div className="tm-empty sm">{t('stock.market.noMatch', { q })}</div>}
      </div>
    </aside>
  );
}
