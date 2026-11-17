'use client';

import Link from 'next/link';
import { use } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Skel, Stat } from '@/components/ui';
import { api } from '@/lib/api';
import { short, timeLeft, usdc } from '@/lib/format';

export default function SquadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const q = useQuery({ queryKey: ['squad', id], queryFn: () => api.squad(id), refetchInterval: 15_000 });
  const s = q.data?.squad;
  return (
    <>
      <Link href="/squads" className="sub" style={{ display: 'inline-block', marginBottom: 14 }}>← Squads</Link>
      {q.isLoading && <Skel h={200} />}
      {s && (
        <>
          <div className="head">
            <div><h1>{s.stock.symbol} squad</h1><div className="sub">{s.status === 'open' ? timeLeft(s.deadline) : s.status}</div></div>
            <span className="pill">{s.status}</span>
          </div>
          <div className="grid g4">
            <Stat k="Seat price" v={usdc(s.seatPrice, 0)} />
            <Stat k="Seats" v={`${s.seatsTaken}/${s.seats}`} />
            <Stat k="Pooled" v={usdc(BigInt(s.seatPrice) * BigInt(s.seatsTaken), 0)} />
            <Stat k="Goal" v={usdc(BigInt(s.seatPrice) * BigInt(s.seats), 0)} />
          </div>
          <div className="bar" style={{ margin: '16px 0' }}><i style={{ width: `${(s.seatsTaken / s.seats) * 100}%` }} /></div>
          <div className="sec"><h2>Members</h2></div>
          <div className="card flat">
            {q.data!.members.map((m) => (
              <div key={m.address} className="row">
                <div className="col"><div className="t">{m.handle ? `@${m.handle}` : short(m.address)}</div><div className="s">{m.refunded ? 'refunded' : `paid ${usdc(m.amount)}`}</div></div>
                {m.shares && <div className="t num">{(Number(m.shares) / 10 ** (s.stock.decimals ?? 8)).toFixed(4)}</div>}
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}
