'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StateTag } from '@/components/StateTag';
import type { Stock } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { price, resumeTime, signedPct, tickerOf, tone } from './fmt';
import { SIcon } from './icons';
import { Sparkline } from './Sparkline';
import { PriceSourceTag } from './PriceSourceTag';
import { LogoImg } from '@/components/LogoImg';
import { useBuying } from '@/lib/buying';

type Filter = 'buyable' | 'all';
type Sort = 'depth' | 'gainers' | 'losers' | 'priceHigh' | 'priceLow';
type PriceBand = 'any' | 'under50' | '50to200' | 'over200';
type ChainPick = 'any' | 'base' | 'solana';

/** The price a row shows: the listed price (Chainlink NAV, or the xStock's market price), else its Base pool's. */
const priceOf = (s: Stock) => (s.price ? Number(s.price.value) : (s.market?.priceUsd ?? null));
const changeOf = (s: Stock) => (s.price ? s.price.change24hPct : (s.market?.change24hPct ?? null));
const inBand = (p: number | null, band: PriceBand) =>
  band === 'any' || (p != null && (band === 'under50' ? p < 50 : band === '50to200' ? p >= 50 && p <= 200 : p > 200));
/** Where it's bought: its Base market, else its xStock (Solana). */
const chainOf = (s: Stock) => (s.market || s.state === 'base' ? 'base' : s.xstock || s.chain === 'solana' ? 'solana' : null);

/** How deep a stock's market is, wherever it's bought: its Base pool, else its xStock on Solana. */
const depth = (s: Stock) => s.market?.liquidityUsd ?? s.xstock?.liquidityUsd ?? 0;

/** Every stock as a market row; the open one is highlighted. Buyable ones first by default. */
export function MarketList({ stocks, loading, current }: { stocks: Stock[] | undefined; loading: boolean; current: string }) {
  const t = useT();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('buyable');
  // Under Buyable: stocks buying is open for, or paused for (weekends and market holidays pause every stock at once).
  const buying = useBuying();
  const [sub, setSub] = useState<'open' | 'paused' | null>(null);
  const subNow = sub ?? (buying.paused ? 'paused' : 'open');
  const subShown = subNow === (buying.paused ? 'paused' : 'open');
  // Filters, the way stock screeners do it: sort, price range, where it's bought, and squads.
  const [showFilters, setShowFilters] = useState(false);
  const [sort, setSort] = useState<Sort>('depth');
  const [band, setBand] = useState<PriceBand>('any');
  const [chain, setChain] = useState<ChainPick>('any');
  const [squadsOnly, setSquadsOnly] = useState(false);
  const active = Number(sort !== 'depth') + Number(band !== 'any') + Number(chain !== 'any') + Number(squadsOnly);
  const reset = () => {
    setSort('depth');
    setBand('any');
    setChain('any');
    setSquadsOnly(false);
  };
  const onRef = useRef<HTMLAnchorElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const buyable = (stocks ?? []).filter((s) => s.buyable);
  // Fall back to every stock if the list carries no market data.
  const useAll = filter === 'all' || buyable.length === 0;

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (useAll ? stocks ?? [] : subShown ? buyable : [])
      .filter((s) => !needle || `${s.symbol} ${s.name}`.toLowerCase().includes(needle))
      .filter((s) => inBand(priceOf(s), band) && (chain === 'any' || chainOf(s) === chain) && (!squadsOnly || s.openSquads > 0))
      .filter((s) => (sort === 'gainers' ? (changeOf(s) ?? 0) > 0 : sort === 'losers' ? (changeOf(s) ?? 0) < 0 : true))
      .sort((a, b) => {
        const byBuyable = Number(b.buyable) - Number(a.buyable);
        if (sort === 'gainers') return changeOf(b)! - changeOf(a)!;
        if (sort === 'losers') return changeOf(a)! - changeOf(b)!;
        if (sort === 'priceHigh' || sort === 'priceLow') {
          const pa = priceOf(a);
          const pb = priceOf(b);
          if (pa == null || pb == null) return Number(pb != null) - Number(pa != null);
          return sort === 'priceHigh' ? pb - pa : pa - pb;
        }
        return byBuyable || depth(b) - depth(a) || a.symbol.localeCompare(b.symbol);
      });
  }, [stocks, buyable, useAll, subShown, q, sort, band, chain, squadsOnly]);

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
          <button
            className={`tm-filter-btn ${showFilters || active ? 'on' : ''}`}
            onClick={() => setShowFilters((v) => !v)}
            aria-expanded={showFilters}
            aria-label={t('stock.filter.title')}
            title={t('stock.filter.title')}
          >
            <SIcon name="sliders" size={15} />
            {active > 0 && <span className="num">{active}</span>}
          </button>
        </div>
        {showFilters && (
          <div className="tm-filters">
            <label>
              <span>{t('stock.filter.sort')}</span>
              <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                <option value="depth">{t('stock.filter.sort.depth')}</option>
                <option value="gainers">{t('stock.filter.sort.gainers')}</option>
                <option value="losers">{t('stock.filter.sort.losers')}</option>
                <option value="priceHigh">{t('stock.filter.sort.priceHigh')}</option>
                <option value="priceLow">{t('stock.filter.sort.priceLow')}</option>
              </select>
            </label>
            <label>
              <span>{t('stock.filter.price')}</span>
              <select value={band} onChange={(e) => setBand(e.target.value as PriceBand)}>
                <option value="any">{t('stock.filter.any')}</option>
                <option value="under50">{t('stock.filter.price.under50')}</option>
                <option value="50to200">{t('stock.filter.price.50to200')}</option>
                <option value="over200">{t('stock.filter.price.over200')}</option>
              </select>
            </label>
            <label>
              <span>{t('stock.filter.chain')}</span>
              <select value={chain} onChange={(e) => setChain(e.target.value as ChainPick)}>
                <option value="any">{t('stock.filter.any')}</option>
                <option value="base">Base</option>
                <option value="solana">Solana</option>
              </select>
            </label>
            <label className="check">
              <input type="checkbox" checked={squadsOnly} onChange={(e) => setSquadsOnly(e.target.checked)} />
              <span>{t('stock.filter.squads')}</span>
            </label>
            {active > 0 && <button className="tm-filters-reset" onClick={reset}>{t('stock.filter.reset')}</button>}
          </div>
        )}
        <div className="tm-seg sm full">
          <button className={!useAll ? 'on' : ''} onClick={() => setFilter('buyable')}>{t('stock.market.buyable')} <span className="num">{buyable.length || ''}</span></button>
          <button className={useAll ? 'on' : ''} onClick={() => setFilter('all')}>{t('stock.market.all')} <span className="num">{stocks?.length ?? ''}</span></button>
        </div>
        {!useAll && (
          <div className="tm-seg sm full">
            <button className={subNow === 'open' ? 'on' : ''} onClick={() => setSub('open')}>{t('stock.market.openNow')}</button>
            <button className={subNow === 'paused' ? 'on' : ''} onClick={() => setSub('paused')}>{t('stock.market.paused')}</button>
          </div>
        )}
        <div className="tm-markets-cols"><span>{t('stock.market.market')}</span><span>{t('stock.market.priceChange')}</span></div>
      </div>
      <div className="tm-markets-list" ref={listRef}>
        {loading && Array.from({ length: 9 }, (_, i) => <div key={i} className="skel" style={{ height: 44, margin: '6px 10px', borderRadius: 10 }} />)}
        {list.map((s) => {
          const on = s.address.toLowerCase() === current.toLowerCase();
                    const nav = priceOf(s);
          const ch = changeOf(s);
          return (
            <Link key={s.address} ref={on ? onRef : undefined} href={`/stocks/${s.address}`} className={`tm-mrow ${on ? 'on' : ''}`} aria-current={on ? 'page' : undefined}>
              <div className="tm-mlogo"><LogoImg icon={s.icon} fallback={tickerOf(s.symbol).slice(0, 3)} /></div>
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
          );
        })}
        {!loading && list.length === 0 && (
          <div className="tm-empty sm">
            {!useAll && !subShown
              ? subNow === 'open' ? t('stock.market.noneOpen', { when: resumeTime(buying.resumesAt) }) : t('stock.market.nonePaused')
              : t('stock.market.noMatch', { q })}
          </div>
        )}
      </div>
    </aside>
  );
}
