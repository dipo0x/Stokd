'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Logo, Skel } from '@/components/ui';
import { api } from '@/lib/api';
import { timeLeft, usdc } from '@/lib/format';

export default function Squads() {
  const squads = useQuery({ queryKey: ['squads', 'open', 50], queryFn: () => api.squads() });
  return (
    <>
      <div className="head"><div><h1>Squads</h1><div className="sub">Pool a seat, buy together, each keep your share.</div></div></div>
      <div className="card flat">
        {squads.isLoading && <div style={{ padding: 18 }}><Skel h={200} /></div>}
        {squads.data?.length === 0 && <div className="empty">No squads are filling. Start one from the app.</div>}
        {squads.data?.map((s) => (
          <Link key={s.id} href={`/squads/${s.id}`} className="row">
            <Logo symbol={s.stock.symbol} />
            <div className="col">
              <div className="t">{s.stock.symbol ?? 'Stock'} · {usdc(s.seatPrice, 0)} a seat</div>
              <div className="s">{s.seatsTaken}/{s.seats} seats · {s.seatsLeft} left · {timeLeft(s.deadline)}</div>
              <div className="bar"><i style={{ width: `${(s.seatsTaken / s.seats) * 100}%` }} /></div>
            </div>
          </Link>
        ))}
      </div>
    </>
  );
}
