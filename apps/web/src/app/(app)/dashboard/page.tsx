'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { LoadError } from '@/components/LoadError';
import { Skel, Stat, StockRow, Logo, useStockOf } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { timeLeft, usd, usdc, pct } from '@/lib/format';
import { useT } from '@/lib/i18n';

export default function Dashboard() {
  const { user } = useAuth();
  const t = useT();
  const stockOf = useStockOf();
  const handle = user?.handle ?? null;
  const portfolio = useQuery({ queryKey: ['portfolio', handle], queryFn: () => api.portfolio(handle!), enabled: !!handle });
  const stocks = useQuery({ queryKey: ['stocks'], queryFn: api.stocks });
  const squads = useQuery({ queryKey: ['squads', 'open'], queryFn: () => api.squads('status=open&limit=6') });
  const p = portfolio.data?.performance;
  // Only stocks you can buy (on Base or on Solana); one you can only watch isn't hot, it's just listed.
  const hot = (stocks.data ?? []).filter((s) => s.buyable).sort((a, b) => b.openSquads - a.openSquads || Number(b.stacked) - Number(a.stacked)).slice(0, 6);

  return (
    <>
      <div className="head">
        <div>
          <h1>{handle ? t('dash.greeting', { handle }) : t('dash.title')}</h1>
          <div className="sub">{t('dash.sub')}</div>
        </div>
        <Link href="/squads" className="btn">{t('dash.findSquad')}</Link>
      </div>

      <div className="grid g4">
        <Stat k={t('dash.stat.value')} v={p ? usdc(p.value) : portfolio.isLoading ? '…' : usdc(0)} sub={p?.dayChangePct != null ? t('common.today', { pct: pct(p.dayChangePct) }) : undefined} />
        <Stat k={t('dash.stat.pnl')} v={p ? usdc(p.pnl) : portfolio.isLoading ? '…' : usdc(0)} sub={p?.pnlPct != null ? pct(p.pnlPct) : undefined} />
        <Stat k={t('dash.stat.invested')} v={portfolio.data ? usdc(portfolio.data.invested) : portfolio.isLoading ? '…' : usdc(0)} />
        <Stat k={t('dash.stat.openSeats')} v={portfolio.data?.openSeats ?? (portfolio.isLoading ? '…' : 0)} />
      </div>

      <div className="sec"><h2>{t('dash.squads.title')}</h2><Link href="/squads">{t('dash.squads.all')}</Link></div>
      <div className="card flat">
        {squads.isLoading && <div style={{ padding: 18 }}><Skel h={100} /></div>}
        {squads.data?.length === 0 && <div className="empty">{t('dash.squads.empty')}</div>}
        {squads.data?.map((s) => {
          const stock = stockOf(s.stock);
          return (
            <Link key={s.id} href={`/squads/${s.code ?? s.id}`} className="row">
              <Logo icon={stock.icon} symbol={stock.symbol} />
              <div className="col">
                <div className="t">{t('common.seatPrice', { symbol: stock.symbol ?? t('common.stock'), price: usdc(s.seatPrice, 0) })}</div>
                <div className="s">{t('common.seats', { taken: s.seatsTaken, total: s.seats })} · {timeLeft(s.deadline, t)}</div>
                <div className="bar"><i style={{ width: `${(s.seatsTaken / s.seats) * 100}%` }} /></div>
              </div>
            </Link>
          );
        })}
      </div>

      <div className="sec"><h2>{t('dash.hot.title')}</h2><Link href="/stocks">{t('dash.hot.all')}</Link></div>
      <div className="card flat">
        {stocks.isLoading && <div style={{ padding: 18 }}><Skel h={160} /></div>}
        {stocks.isError && <div style={{ padding: 14 }}><LoadError error={stocks.error} onRetry={() => void stocks.refetch()} /></div>}
        {!stocks.isLoading && !stocks.isError && hot.length === 0 && <div style={{ padding: 18, color: 'var(--mute)' }}>{t('dash.hot.empty')}</div>}
        {hot.map((s) => <StockRow key={s.address} s={s} />)}
      </div>
    </>
  );
}
