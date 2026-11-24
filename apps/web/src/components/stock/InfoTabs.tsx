'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { Holder, OpenSquad, StockDetail, StockTrade } from '@/lib/api';
import { usdc } from '@/lib/format';
import { safeHref } from '@/lib/safeUrl';
import { useT } from '@/lib/i18n';
import { About } from './About';
import { Financials } from './Financials';
import { agoShort, bigUsd, leftShort, rich, short, tokenAmount } from './fmt';
import { SIcon } from './icons';
import { TradesTable } from './TradesTable';

type Tab = 'trades' | 'squads' | 'holders' | 'financials' | 'about' | 'news';

type Props = {
  detail: StockDetail;
  ticker: string;
  tradable: boolean;
  /** Bought on Solana with no Base market: squads and holders on Base don't apply. */
  onSolana: boolean;
  trades: { data: StockTrade[] | undefined; loading: boolean };
  squads: { data: OpenSquad[] | undefined; loading: boolean };
  holders: { data: { holders: Holder[]; count: number } | undefined; loading: boolean };
};

export function InfoTabs({ detail, ticker, tradable, onSolana, trades, squads, holders }: Props) {
  const t = useT();
  const first: Tab = tradable ? 'trades' : onSolana ? 'about' : 'squads';
  const [tab, setTab] = useState<Tab>(first);
  const [picked, setPicked] = useState(false);
  useEffect(() => {
    if (!picked) setTab(first);
  }, [first, picked]);

  const tabs: { id: Tab; label: string; count?: number; hide?: boolean }[] = [
    { id: 'trades', label: t('stock.tabs.trades'), hide: !tradable },
    { id: 'squads', label: t('stock.tabs.squads'), count: squads.data?.length, hide: onSolana },
    { id: 'holders', label: t('stock.tabs.holders'), count: holders.data?.count, hide: onSolana },
    { id: 'financials', label: t('stock.tabs.financials') },
    { id: 'about', label: t('stock.tabs.about') },
    { id: 'news', label: t('stock.tabs.news'), count: detail.news?.length },
  ];

  return (
    <section className="tm-card tm-tabs-card">
      <div className="tm-tabs" role="tablist">
        {tabs.filter((x) => !x.hide).map((x) => (
          <button key={x.id} role="tab" aria-selected={tab === x.id} className={tab === x.id ? 'on' : ''} onClick={() => { setPicked(true); setTab(x.id); }}>
            {x.id === 'trades' && <i className="tm-livedot" />}
            {x.label}
            {x.count != null && x.count > 0 && <span className="tm-count num">{x.count}</span>}
          </button>
        ))}
      </div>
      <div className="tm-tabpane" key={tab}>
        {tab === 'trades' && <TradesTable trades={trades.data} loading={trades.loading} ticker={ticker} />}
        {tab === 'squads' && <Squads squads={squads.data} loading={squads.loading} ticker={ticker} address={detail.stock.address} />}
        {tab === 'holders' && <Holders data={holders.data} loading={holders.loading} ticker={ticker} />}
        {tab === 'financials' && <Financials detail={detail} />}
        {tab === 'about' && <About detail={detail} />}
        {tab === 'news' && <News items={detail.news} />}
      </div>
    </section>
  );
}

function Squads({ squads, loading, ticker, address }: { squads: OpenSquad[] | undefined; loading: boolean; ticker: string; address: string }) {
  const t = useT();
  return (
    <div>
      <div className="tm-pane-h">
        <span className="tm-fine">{t('stock.tabs.squadsIntro')}</span>
        <a className="tm-btn sm ghost" href={`stokd://squad/new?stock=${address}`} title={t('stock.tabs.opensApp')}>
          <SIcon name="plus" size={14} /> {t('stock.tabs.startSquad')}
        </a>
      </div>
      {loading && <div className="tm-pad"><div className="skel" style={{ height: 120 }} /></div>}
      {squads?.length === 0 && <div className="tm-empty sm">{t('stock.tabs.noSquads', { symbol: ticker })}</div>}
      {squads?.map((s) => (
        <Link key={s.id} href={`/squads/${s.id}`} className="tm-squad">
          <div className="tm-squad-ic"><SIcon name="users" size={17} /></div>
          <div className="tm-squad-main">
            <div className="t">{t('stock.tabs.squadName', { symbol: ticker })} <span className="mute">{t('stock.tabs.squadBy', { creator: short(s.creator) })}</span></div>
            <div className="tm-seats" aria-label={t(s.seats === 1 ? 'stock.tabs.seatsTakenOne' : 'stock.tabs.seatsTakenMany', { taken: s.seatsTaken, total: s.seats })}>
              {Array.from({ length: s.seats }, (_, i) => <i key={i} className={i < s.seatsTaken ? 'on' : ''} />)}
            </div>
          </div>
          <div className="tm-squad-r num">
            <div>{rich(t('stock.tabs.seatPrice'), { price: <b>{usdc(s.seatPrice, 0)}</b> })}</div>
            <div className="mute">{t(s.seatsLeft === 1 ? 'stock.tabs.seatsLeftOne' : 'stock.tabs.seatsLeftMany', { n: s.seatsLeft })} · {leftShort(s.deadline, t)}</div>
          </div>
        </Link>
      ))}
    </div>
  );
}

function Holders({ data, loading, ticker }: { data: { holders: Holder[]; count: number } | undefined; loading: boolean; ticker: string }) {
  const t = useT();
  if (loading) return <div className="tm-pad"><div className="skel" style={{ height: 160 }} /></div>;
  if (!data || data.holders.length === 0) return <div className="tm-empty sm">{t('stock.tabs.noHolders', { symbol: ticker })}</div>;
  const total = data.holders.reduce((a, h) => a + h.tokens, 0) || 1;
  return (
    <div>
      <div className="tm-pane-h"><span className="tm-fine">{t('stock.tabs.holdersIntro', { symbol: ticker })}</span></div>
      <table className="tm-table">
        <thead><tr><th>#</th><th>{t('stock.tabs.member')}</th><th className="r">{t('stock.tabs.tokens')}</th><th className="r">{t('stock.tabs.value')}</th><th className="r">{t('stock.tabs.share')}</th></tr></thead>
        <tbody>
          {data.holders.map((h, i) => (
            <tr key={h.address}>
              <td className="mute num">{i + 1}</td>
              <td>
                <span className="tm-member">
                  <span className="tm-av">{h.avatar && /^https?:/.test(h.avatar) ? <img src={h.avatar} alt="" /> : (h.handle ?? h.address.slice(2)).slice(0, 1).toUpperCase()}</span>
                  {h.handle ? `@${h.handle}` : short(h.address)}
                </span>
              </td>
              <td className="r num">{tokenAmount(h.tokens)}</td>
              <td className="r num">{h.value != null ? bigUsd(h.value) : '—'}</td>
              <td className="r num">
                <span className="tm-share"><i style={{ width: `${(h.tokens / total) * 100}%` }} /></span>
                {((h.tokens / total) * 100).toFixed(1)}%
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function News({ items }: { items: StockDetail['news'] }) {
  const t = useT();
  if (!items || items.length === 0) return <div className="tm-empty sm">{t('stock.tabs.noNews')}</div>;
  return (
    <div>
      {items.filter((n) => safeHref(n.url)).map((n) => (
        <a key={n.url} className="tm-news" href={safeHref(n.url)} target="_blank" rel="noreferrer">
          <div className="tm-news-meta">{n.source ?? t('stock.tabs.news')} · {agoShort(n.publishedAt, t)}</div>
          <div className="tm-news-t">{n.title}</div>
          <SIcon name="external" size={13} />
        </a>
      ))}
    </div>
  );
}
