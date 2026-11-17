'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Skel, Stat, StockRow, Logo } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { timeLeft, usd, usdc, pct } from '@/lib/format';

export default function Dashboard() {
  const { user } = useAuth();
  const handle = user?.handle ?? null;
  const portfolio = useQuery({ queryKey: ['portfolio', handle], queryFn: () => api.portfolio(handle!), enabled: !!handle });
  const stocks = useQuery({ queryKey: ['stocks'], queryFn: api.stocks });
  const squads = useQuery({ queryKey: ['squads', 'open'], queryFn: () => api.squads('status=open&limit=6') });
  const p = portfolio.data?.performance;
  const hot = [...(stocks.data ?? [])].sort((a, b) => b.openSquads - a.openSquads || Number(b.stacked) - Number(a.stacked)).slice(0, 6);

  return (
    <>
      <div className="head">
        <div>
          <h1>{handle ? `Hey, @${handle}` : 'Dashboard'}</h1>
          <div className="sub">Your squads, your stocks, the market right now.</div>
        </div>
        <Link href="/squads" className="btn">Find a squad</Link>
      </div>

      <div className="grid g4">
        <Stat k="Portfolio value" v={p ? usdc(p.value) : portfolio.isLoading ? '…' : '–'} sub={p?.dayChangePct != null ? `${pct(p.dayChangePct)} today` : undefined} />
        <Stat k="Total P&L" v={p ? usdc(p.pnl) : '–'} sub={p?.pnlPct != null ? pct(p.pnlPct) : undefined} />
        <Stat k="Invested" v={portfolio.data ? usdc(portfolio.data.invested) : '–'} />
        <Stat k="Open seats" v={portfolio.data?.openSeats ?? '–'} />
      </div>

      <div className="sec"><h2>Squads filling now</h2><Link href="/squads">All squads</Link></div>
      <div className="card flat">
        {squads.isLoading && <div style={{ padding: 18 }}><Skel h={100} /></div>}
        {squads.data?.length === 0 && <div className="empty">No squads are filling right now.</div>}
        {squads.data?.map((s) => (
          <Link key={s.id} href={`/squads/${s.id}`} className="row">
            <Logo symbol={s.stock.symbol} />
            <div className="col">
              <div className="t">{s.stock.symbol ?? 'Stock'} · {usdc(s.seatPrice, 0)} a seat</div>
              <div className="s">{s.seatsTaken}/{s.seats} seats · {timeLeft(s.deadline)}</div>
              <div className="bar"><i style={{ width: `${(s.seatsTaken / s.seats) * 100}%` }} /></div>
            </div>
          </Link>
        ))}
      </div>

      <div className="sec"><h2>Hot stocks</h2><Link href="/stocks">Explore all</Link></div>
      <div className="card flat">
        {stocks.isLoading && <div style={{ padding: 18 }}><Skel h={160} /></div>}
        {hot.map((s) => <StockRow key={s.address} s={s} />)}
      </div>
    </>
  );
}
