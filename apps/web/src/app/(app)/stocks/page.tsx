'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Skel, StockRow } from '@/components/ui';
import { api } from '@/lib/api';
import { useT } from '@/lib/i18n';

export default function Stocks() {
  const t = useT();
  const [q, setQ] = useState('');
  const [only, setOnly] = useState<'all' | 'squads'>('all');
  const stocks = useQuery({ queryKey: ['stocks'], queryFn: api.stocks });
  const list = (stocks.data ?? [])
    .filter((s) => (only === 'squads' ? s.openSquads > 0 : true))
    .filter((s) => `${s.symbol} ${s.name}`.toLowerCase().includes(q.toLowerCase()))
    // Stocks you can buy first, wherever they're bought; watch-only ones after, in the API's order.
    .sort((a, b) => (b.buyable ? 1 : 0) - (a.buyable ? 1 : 0));
  return (
    <>
      <div className="head">
        <div><h1>{t('stocks.title')}</h1><div className="sub">{stocks.data ? t('stocks.count', { n: stocks.data.length }) : t('stocks.loading')}</div></div>
        <div className="tabs">
          <button className={only === 'all' ? 'on' : ''} onClick={() => setOnly('all')}>{t('stocks.tab.all')}</button>
          <button className={only === 'squads' ? 'on' : ''} onClick={() => setOnly('squads')}>{t('stocks.tab.squads')}</button>
        </div>
      </div>
      <input className="search" placeholder={t('stocks.search')} value={q} onChange={(e) => setQ(e.target.value)} style={{ marginBottom: 14 }} />
      <div className="card flat">
        {stocks.isLoading && <div style={{ padding: 18 }}><Skel h={300} /></div>}
        {list.map((s) => <StockRow key={s.address} s={s} />)}
        {stocks.data && list.length === 0 && <div className="empty">{t('stocks.empty')}</div>}
      </div>
    </>
  );
}
