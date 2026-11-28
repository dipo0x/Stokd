'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { LoadError } from '@/components/LoadError';
import { Logo, Skel, Stat, Change, useStockOf } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { pct, usdc } from '@/lib/format';
import { useI18n } from '@/lib/i18n';

export default function PortfolioPage() {
  const { user, address } = useAuth();
  const { locale, t } = useI18n();
  const stockOf = useStockOf();
  const handle = user?.handle ?? null;
  const pf = useQuery({ queryKey: ['portfolio', handle], queryFn: () => api.portfolio(handle!), enabled: !!handle });
  const grants = useQuery({ queryKey: ['wallet-boosts', address], queryFn: () => api.walletBoosts(address!), enabled: !!address });
  const p = pf.data?.performance;
  return (
    <>
      <div className="head"><div><h1>{t('portfolio.title')}</h1><div className="sub">{t('portfolio.sub')}</div></div></div>
      {!handle && <div className="card empty">{t('portfolio.noProfile')}</div>}
      {pf.isLoading && <Skel h={120} />}
      {(pf.isError && !pf.data) && <LoadError error={pf.error} onRetry={() => pf.refetch()} />}
      {pf.data && (
        <>
          <div className="grid g4">
            <Stat k={t('portfolio.stat.value')} v={p ? usdc(p.value) : pf.data.holdings.length === 0 ? usdc(0) : '–'} sub={p?.dayChangePct != null ? t('common.today', { pct: pct(p.dayChangePct) }) : undefined} />
            <Stat k={t('portfolio.stat.pnl')} v={p ? usdc(p.pnl) : pf.data.holdings.length === 0 ? usdc(0) : '–'} sub={p?.pnlPct != null ? pct(p.pnlPct) : undefined} />
            <Stat k={t('portfolio.stat.invested')} v={usdc(pf.data.invested)} />
            <Stat k={t('portfolio.stat.openSeats')} v={pf.data.openSeats} />
          </div>
          <div className="sec"><h2>{t('portfolio.holdings')}</h2></div>
          <div className="card flat">
            {pf.data.holdings.length === 0 && <div className="empty">{t('portfolio.empty')}</div>}
            {pf.data.holdings.map((h) => {
              const stock = stockOf({ address: h.stock, symbol: h.symbol });
              return (
                <Link key={h.stock} href={`/stocks/${h.stock}`} className="row">
                  <Logo icon={stock.icon} symbol={stock.symbol} />
                  <div className="col"><div className="t">{stock.symbol}</div><div className="s">{t(h.squads === 1 ? 'portfolio.squads.one' : 'portfolio.squads.other', { n: h.squads })}</div></div>
                  <div className="right"><div className="t num">{(Number(h.shares) / 10 ** (h.decimals ?? 8)).toFixed(4)}</div><div className="s">{t('portfolio.investedIn', { amount: usdc(h.invested) })}</div></div>
                </Link>
              );
            })}
          </div>
        </>
      )}
      {grants.data && grants.data.length > 0 && (
        <>
          <div className="sec"><h2>{t('portfolio.boost')}</h2></div>
          <div className="card flat">
            {grants.data.map((g) => (
              <div key={`${g.poolId}-${g.squadId}`} className="row">
                <span className="pill gold">{t(`portfolio.boost.${g.status}`)}</span>
                <div className="col"><div className="t">{g.symbol}</div><div className="s">{t('portfolio.vests', { date: new Date(g.vestsAt).toLocaleDateString(locale) })}</div></div>
                <div className="t num">{(Number(g.stockAmount) / 10 ** (g.decimals ?? 8)).toFixed(5)}</div>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}
