'use client';

import Link from 'next/link';
import { use, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Chart } from '@/components/Chart';
import { Change, Logo, Skel, Stat } from '@/components/ui';
import { api, type ChartPoint, type ChartRange } from '@/lib/api';
import { compact, timeLeft, usd, usdc, short } from '@/lib/format';

const RANGES: ChartRange[] = ['1D', '1W', '1M', 'ALL'];

export default function StockPage({ params }: { params: Promise<{ address: string }> }) {
  const { address } = use(params);
  const [range, setRange] = useState<ChartRange>('1D');
  const [scrub, setScrub] = useState<ChartPoint | null>(null);
  const detail = useQuery({ queryKey: ['stock', address], queryFn: () => api.stockDetail(address) });
  const chart = useQuery({ queryKey: ['chart', address, range], queryFn: () => api.chart(address, range) });
  const holders = useQuery({ queryKey: ['holders', address], queryFn: () => api.holders(address) });
  const boosts = useQuery({ queryKey: ['boosts', address], queryFn: () => api.boosts(address) });
  const squads = useQuery({ queryKey: ['squads', 'stock', address], queryFn: () => api.squads(`status=open&stock=${address}&limit=20`) });

  const d = detail.data;
  const points = chart.data?.points ?? null;
  const sum = chart.data?.summary;
  const price = scrub?.v ?? d?.quote?.nav ?? null;
  const up = (sum?.change ?? d?.quote?.change24h ?? 0) >= 0;

  return (
    <>
      <Link href="/stocks" className="sub" style={{ display: 'inline-block', marginBottom: 14 }}>← Stocks</Link>
      {detail.isLoading && <Skel h={140} />}
      {d && (
        <>
          <div className="head">
            <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
              <Logo icon={d.stock.icon} symbol={d.stock.symbol} />
              <div><h1>{d.stock.symbol}</h1><div className="sub">{d.stock.name}</div></div>
            </div>
            <div className="right">
              <h1 className="num">{usd(price)}</h1>
              <div className="sub"><Change value={sum?.changePct ?? d.quote?.change24hPct} /> {sum ? `${range}` : ''}</div>
            </div>
          </div>

          <div className="card">
            <div style={{ marginBottom: 12 }} className="tabs">
              {RANGES.map((r) => <button key={r} className={r === range ? 'on' : ''} onClick={() => setRange(r)}>{r}</button>)}
            </div>
            {chart.isLoading && <Skel h={300} />}
            {points && points.length > 1 ? <Chart points={points} up={up} onScrub={setScrub} /> : !chart.isLoading && <div className="empty">No price history for this range yet.</div>}
          </div>

          <div className="grid g4" style={{ marginTop: 14 }}>
            <Stat k="Market cap" v={d.stats.marketCap ? `$${compact(d.stats.marketCap)}` : '–'} />
            <Stat k="P/E ratio" v={d.stats.peRatio?.toFixed(1) ?? '–'} />
            <Stat k="Dividend yield" v={d.stats.dividendYield != null ? `${d.stats.dividendYield.toFixed(2)}%` : '–'} />
            <Stat k="Day range" v={d.quote?.day ? `${usd(d.quote.day.low, 0)}–${usd(d.quote.day.high, 0)}` : '–'} />
          </div>

          {boosts.data && boosts.data.length > 0 && (
            <>
              <div className="sec"><h2>Boost pools</h2></div>
              <div className="card flat">
                {boosts.data.map((b) => (
                  <div key={b.poolId} className="row">
                    <span className="pill gold">+{(b.rateBps / 100).toFixed(1)}%</span>
                    <div className="col"><div className="t">{usdc(b.remaining, 0)} left in pool</div><div className="s">Up to {usdc(b.capPerBuyer, 0)} each · {timeLeft(b.endsAt)} · vests in {b.vestDays}d</div></div>
                  </div>
                ))}
              </div>
            </>
          )}

          <div className="sec"><h2>Open squads</h2></div>
          <div className="card flat">
            {squads.data?.length === 0 && <div className="empty">No open squads for {d.stock.symbol}. Start one in the app.</div>}
            {squads.data?.map((s) => (
              <Link key={s.id} href={`/squads/${s.id}`} className="row">
                <div className="col"><div className="t">{usdc(s.seatPrice, 0)} a seat</div><div className="s">{s.seatsTaken}/{s.seats} seats · {timeLeft(s.deadline)}</div></div>
              </Link>
            ))}
          </div>

          <div className="grid g2" style={{ marginTop: 14, alignItems: 'start' }}>
            <div className="card flat">
              <div style={{ padding: '14px 18px' }}><h2>Holders on Stokd</h2></div>
              {holders.data?.holders.length === 0 && <div className="empty">No Stokd member holds this yet.</div>}
              {holders.data?.holders.slice(0, 8).map((h) => (
                <div key={h.address} className="row"><div className="col"><div className="t">{h.handle ? `@${h.handle}` : short(h.address)}</div></div><div className="t num">{h.value != null ? usd(h.value) : h.tokens.toFixed(3)}</div></div>
              ))}
            </div>
            {d.company && (
              <div className="card">
                <h2>{d.company.name}</h2>
                <p className="sub" style={{ lineHeight: 1.5 }}>{d.company.summary?.slice(0, 380)}{(d.company.summary?.length ?? 0) > 380 ? '…' : ''}</p>
                <div className="s" style={{ marginTop: 12 }}>{[d.company.ceo && `CEO ${d.company.ceo}`, d.company.headquarters, d.company.industry].filter(Boolean).join(' · ')}</div>
              </div>
            )}
          </div>

          {d.news && d.news.length > 0 && (
            <>
              <div className="sec"><h2>News</h2></div>
              <div className="card flat">
                {d.news.slice(0, 6).map((n) => (
                  <a key={n.url} className="row" href={n.url} target="_blank" rel="noreferrer">
                    <div className="col"><div className="t" style={{ whiteSpace: 'normal' }}>{n.title}</div><div className="s">{n.source} · {new Date(n.publishedAt).toLocaleDateString()}</div></div>
                  </a>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </>
  );
}
