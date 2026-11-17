'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Logo, Skel, Stat, Change } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { pct, usdc } from '@/lib/format';

export default function PortfolioPage() {
  const { user, address } = useAuth();
  const handle = user?.handle ?? null;
  const pf = useQuery({ queryKey: ['portfolio', handle], queryFn: () => api.portfolio(handle!), enabled: !!handle });
  const grants = useQuery({ queryKey: ['wallet-boosts', address], queryFn: () => api.walletBoosts(address!), enabled: !!address });
  const p = pf.data?.performance;
  return (
    <>
      <div className="head"><div><h1>Portfolio</h1><div className="sub">What you hold, straight from your wallet.</div></div></div>
      {!handle && <div className="card empty">Finish your profile in the app to see your portfolio here.</div>}
      {pf.isLoading && <Skel h={120} />}
      {pf.data && (
        <>
          <div className="grid g4">
            <Stat k="Value" v={p ? usdc(p.value) : '–'} sub={p?.dayChangePct != null ? `${pct(p.dayChangePct)} today` : undefined} />
            <Stat k="P&L" v={p ? usdc(p.pnl) : '–'} sub={p?.pnlPct != null ? pct(p.pnlPct) : undefined} />
            <Stat k="Invested" v={usdc(pf.data.invested)} />
            <Stat k="Open seats" v={pf.data.openSeats} />
          </div>
          <div className="sec"><h2>Holdings</h2></div>
          <div className="card flat">
            {pf.data.holdings.length === 0 && <div className="empty">No holdings yet. Join a squad to buy your first stock.</div>}
            {pf.data.holdings.map((h) => (
              <Link key={h.stock} href={`/stocks/${h.stock}`} className="row">
                <Logo symbol={h.symbol} />
                <div className="col"><div className="t">{h.symbol}</div><div className="s">{h.squads} squad{h.squads === 1 ? '' : 's'}</div></div>
                <div className="right"><div className="t num">{(Number(h.shares) / 10 ** (h.decimals ?? 8)).toFixed(4)}</div><div className="s">{usdc(h.invested)} in</div></div>
              </Link>
            ))}
          </div>
        </>
      )}
      {grants.data && grants.data.length > 0 && (
        <>
          <div className="sec"><h2>Boost vault</h2></div>
          <div className="card flat">
            {grants.data.map((g) => (
              <div key={`${g.poolId}-${g.squadId}`} className="row">
                <span className="pill gold">{g.status}</span>
                <div className="col"><div className="t">{g.symbol}</div><div className="s">vests {new Date(g.vestsAt).toLocaleDateString()}</div></div>
                <div className="t num">{(Number(g.stockAmount) / 10 ** (g.decimals ?? 8)).toFixed(5)}</div>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}
