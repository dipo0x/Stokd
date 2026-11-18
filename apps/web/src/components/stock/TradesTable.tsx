'use client';

import { useEffect, useRef } from 'react';
import type { StockTrade } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { agoShort, basescan, price, short, usd } from './fmt';
import { useNow } from './hooks';
import { SIcon } from './icons';

const shares = (n: number) => (n >= 100 ? n.toFixed(0) : n >= 1 ? n.toFixed(2) : n.toFixed(4));

/** Every buy and sell of this stock on Base, by anyone, newest first. New rows flash in. */
export function TradesTable({ trades, loading, ticker }: { trades: StockTrade[] | undefined; loading: boolean; ticker: string }) {
  const { t, locale } = useI18n();
  const now = useNow();
  const seen = useRef<Set<string> | null>(null);
  const fresh = new Set<string>();
  const keyOf = (t: StockTrade) => `${t.tx}-${t.time}-${t.usd}`;
  if (trades && seen.current) for (const tr of trades) if (!seen.current.has(keyOf(tr))) fresh.add(keyOf(tr));
  useEffect(() => {
    if (trades) seen.current = new Set(trades.map(keyOf));
  }, [trades]);

  if (loading) return <div className="tm-pad"><div className="skel" style={{ height: 220 }} /></div>;
  if (!trades || trades.length === 0) return <div className="tm-empty sm">{t('stock.tabs.noTrades', { symbol: ticker })}</div>;

  const buys = trades.filter((tr) => tr.side === 'buy');
  const buyUsd = buys.reduce((a, tr) => a + tr.usd, 0);
  const sellUsd = trades.reduce((a, tr) => a + (tr.side === 'sell' ? tr.usd : 0), 0);
  const total = buyUsd + sellUsd || 1;

  return (
    <div>
      <div className="tm-flow">
        <span className="up num">{t('stock.tabs.buysTotal', { amount: usd(buyUsd) })}</span>
        <div className="tm-flow-bar"><i style={{ width: `${(buyUsd / total) * 100}%` }} /></div>
        <span className="down num">{t('stock.tabs.sellsTotal', { amount: usd(sellUsd) })}</span>
        <span className="tm-fine">{t(trades.length === 1 ? 'stock.tabs.lastTradesOne' : 'stock.tabs.lastTradesMany', { n: trades.length })}</span>
      </div>
      <div className="tm-table-wrap">
        <table className="tm-table">
          <thead>
            <tr><th>{t('stock.tabs.time')}</th><th>{t('stock.tabs.side')}</th><th className="r">{t('stock.tabs.price')}</th><th className="r">{t('stock.tabs.size')}</th><th className="r">{t('stock.tabs.value')}</th><th className="r">{t('stock.tabs.trader')}</th><th aria-label={t('stock.tabs.transaction')} /></tr>
          </thead>
          <tbody>
            {trades.slice(0, 40).map((tr) => {
              const k = keyOf(tr);
              return (
                <tr key={k} className={fresh.has(k) ? 'new' : ''}>
                  <td className="mute num" title={new Date(tr.time).toLocaleString(locale)}>{agoShort(tr.time, t, now)}</td>
                  <td><span className={`tm-sidebadge ${tr.side}`}>{tr.side === 'buy' ? t('stock.tabs.buy') : t('stock.tabs.sell')}</span></td>
                  <td className="r num">{price(tr.price)}</td>
                  <td className="r num">{shares(tr.shares)} <span className="mute">{ticker}</span></td>
                  <td className={`r num ${tr.side === 'buy' ? 'up' : 'down'}`}>{usd(tr.usd)}</td>
                  <td className="r"><a className="tm-mono tm-hl" href={basescan.address(tr.trader)} target="_blank" rel="noreferrer">{short(tr.trader)}</a></td>
                  <td className="r"><a className="tm-txlink" href={basescan.tx(tr.tx)} target="_blank" rel="noreferrer" aria-label={t('stock.tabs.basescan')}><SIcon name="external" size={13} /></a></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
