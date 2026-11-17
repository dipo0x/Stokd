'use client';

import { useQuery } from '@tanstack/react-query';
import { Logo, Skel } from '@/components/ui';
import { api } from '@/lib/api';
import { timeLeft, usdc } from '@/lib/format';

export default function Sponsor() {
  const pools = useQuery({ queryKey: ['boosts'], queryFn: () => api.boosts() });
  return (
    <>
      <div className="head"><div><h1>Sponsor</h1><div className="sub">Fund a boost pool and reward the squads that buy your stock. Funding opens once the contracts are live on Base.</div></div></div>
      <div className="sec" style={{ marginTop: 0 }}><h2>Live pools</h2></div>
      <div className="card flat">
        {pools.isLoading && <div style={{ padding: 18 }}><Skel h={100} /></div>}
        {pools.data?.length === 0 && <div className="empty">No pools are funded yet.</div>}
        {pools.data?.map((b) => (
          <div key={b.poolId} className="row">
            <Logo icon={b.stock.icon} symbol={b.stock.symbol} />
            <div className="col"><div className="t">{b.stock.symbol} · +{(b.rateBps / 100).toFixed(1)}%</div><div className="s">{usdc(b.remaining, 0)} left · cap {usdc(b.capPerBuyer, 0)} each · {timeLeft(b.endsAt)}</div></div>
          </div>
        ))}
      </div>
    </>
  );
}
