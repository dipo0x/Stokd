'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { LoadError } from '@/components/LoadError';
import { Logo, Skel, Stat, Change, useStockOf } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { pct, usd, usdc } from '@/lib/format';
import { useI18n } from '@/lib/i18n';

export default function PortfolioPage() {
  const { user, address } = useAuth();
  const { locale, t } = useI18n();
  const stockOf = useStockOf();
  const handle = user?.handle ?? null;
  const pf = useQuery({ queryKey: ['portfolio', handle], queryFn: () => api.portfolio(handle!), enabled: !!handle });
  const grants = useQuery({ queryKey: ['wallet-boosts', address], queryFn: () => api.walletBoosts(address!), enabled: !!address });
  const p = pf.data?.performance;
  const wallet = useQuery({ queryKey: ['positions', address], queryFn: api.positions, enabled: !!address, refetchInterval: 60_000 });
  return (
    <>
      <div className="head"><div><h1>{t('portfolio.title')}</h1><div className="sub">{t('portfolio.sub')}</div></div></div>
      {!handle && <div className="card empty">{t('portfolio.noProfile')}</div>}
      {pf.isLoading && <Skel h={120} />}
      {(pf.isError && !pf.data) && <LoadError error={pf.error} onRetry={() => pf.refetch()} />}
      {pf.data && (
        <>
          {pf.data.private && <div className="mute" style={{ marginBottom: 12 }}>{t('portfolio.privateOwn')}</div>}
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
      {address && (
        <>
          <div className="sec">
            <h2>{t('portfolio.wallet.title')}</h2>
            {wallet.data && wallet.data.positions.length > 0 && <span className="mute num">{usd(wallet.data.total)}</span>}
          </div>
          <div className="card flat">
            {wallet.isLoading && <Skel h={64} />}
            {wallet.isError && !wallet.data && <LoadError error={wallet.error} onRetry={() => wallet.refetch()} />}
            {wallet.data && wallet.data.positions.length === 0 && <div className="empty">{t('portfolio.wallet.empty')}</div>}
            {wallet.data?.positions.map((w) => {
              const stock = stockOf({ address: w.address, symbol: w.symbol });
              const gain = w.unrealized;
              return (
                <Link key={w.address} href={`/stocks/${w.address}`} className="row">
                  <Logo icon={w.icon ?? stock.icon} symbol={w.symbol} />
                  <div className="col">
                    <div className="t">{w.symbol}</div>
                    <div className="s">
                      {w.price != null ? t('portfolio.wallet.line', { shares: w.shares.toLocaleString(locale, { maximumFractionDigits: 4 }), price: usd(w.price) }) : t('portfolio.wallet.noPrice')}
                      {w.avgBuy != null && ` · ${t('portfolio.wallet.avg', { price: usd(w.avgBuy) })}`}
                    </div>
                  </div>
                  <div className="right">
                    <div className="t num">{usd(w.value)}</div>
                    {gain != null && (
                      <div className={`s num ${gain >= 0 ? 'up' : 'down'}`}>
                        {gain >= 0 ? '+' : '−'}
                        {usd(Math.abs(gain))}
                      </div>
                    )}
                  </div>
                </Link>
              );
            })}
          </div>
          {wallet.data && wallet.data.positions.length > 0 && <div className="sub" style={{ marginTop: 8 }}>{t('portfolio.wallet.sub')}</div>}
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
