'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Skel, StockRow } from '@/components/ui';
import { api } from '@/lib/api';

export default function Stocks() {
  const [q, setQ] = useState('');
  const [only, setOnly] = useState<'all' | 'squads'>('all');
  const stocks = useQuery({ queryKey: ['stocks'], queryFn: api.stocks });
  const list = (stocks.data ?? [])
    .filter((s) => (only === 'squads' ? s.openSquads > 0 : true))
    .filter((s) => `${s.symbol} ${s.name}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <div className="head">
        <div><h1>Stocks</h1><div className="sub">{stocks.data ? `${stocks.data.length} tokenized stocks on Base` : 'Loading…'}</div></div>
        <div className="tabs">
          <button className={only === 'all' ? 'on' : ''} onClick={() => setOnly('all')}>All</button>
          <button className={only === 'squads' ? 'on' : ''} onClick={() => setOnly('squads')}>With squads</button>
        </div>
      </div>
      <input className="search" placeholder="Search by name or ticker" value={q} onChange={(e) => setQ(e.target.value)} style={{ marginBottom: 14 }} />
      <div className="card flat">
        {stocks.isLoading && <div style={{ padding: 18 }}><Skel h={300} /></div>}
        {list.map((s) => <StockRow key={s.address} s={s} />)}
        {stocks.data && list.length === 0 && <div className="empty">Nothing matches.</div>}
      </div>
    </>
  );
}
