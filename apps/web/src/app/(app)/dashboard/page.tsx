'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { LoadError } from '@/components/LoadError';
import { Withdraw } from '@/components/Withdraw';
import { Skel, Stat, StockRow, Logo, useStockOf } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { timeLeft, usd, usdc, pct } from '@/lib/format';
import { useT } from '@/lib/i18n';

export default function Dashboard() {
  const { user, address } = useAuth();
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

      {address && <WalletCard address={address} />}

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

/**
 * Where the money lives: the signed-in wallet's address with copy and a Basescan link, and the plain fact that
 * Stokd never holds it. Every buy is approved by the person (or inside limits they signed for an agent).
 */
function WalletCard({ address }: { address: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const short = `${address.slice(0, 6)}…${address.slice(-4)}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {}
  };
  return (
    <section className="card wallet-card">
      <div className="wallet-top">
        <span className="wallet-mark" aria-hidden />
        <div className="wallet-id">
          <button type="button" className="wallet-addr" onClick={copy} title={t('dash.wallet.copy')}>
            {short}
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              {copied ? <path d="M20 6L9 17l-5-5" /> : <><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 012-2h9" /></>}
            </svg>
          </button>
          <span className="wallet-sub">{copied ? t('dash.wallet.copied') : t('dash.wallet.title')}</span>
        </div>
      </div>
      <p className="wallet-body">{t('dash.wallet.body')}</p>
      <div className="wallet-actions">
        <button type="button" className={`btn sm ${withdrawing ? 'ghost' : ''}`} aria-expanded={withdrawing} onClick={() => setWithdrawing((w) => !w)}>
          {withdrawing ? t('withdraw.cancel') : t('withdraw.title')}
        </button>
        <a className="wallet-link" href={`https://basescan.org/address/${address}`} target="_blank" rel="noreferrer">
          {t('dash.wallet.view')}
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M7 17L17 7M8 7h9v9" /></svg>
        </a>
      </div>
      {withdrawing && (
        <div className="wallet-withdraw">
          <Withdraw address={address} onDone={() => setWithdrawing(false)} />
        </div>
      )}
    </section>
  );
}
