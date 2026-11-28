'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { LoadError } from '@/components/LoadError';
import { PopWindow } from '@/components/PopWindow';
import { ProfileForm } from '@/components/ProfileForm';
import { UserAvatar } from '@/components/UserAvatar';
import { CountUp, trackGlow } from '@/components/motion';
import { Withdraw } from '@/components/Withdraw';
import { Skel, StockRow, Logo, useStockOf } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { timeLeft, usdc, pct } from '@/lib/format';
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
    <div className="dash">
      <div className="head">
        <div>
          <h1>{handle ? t('dash.greeting', { handle }) : t('dash.title')}</h1>
          <div className="sub">{t('dash.sub')}</div>
        </div>
        <Link href="/squads" className="btn">{t('dash.findSquad')}</Link>
      </div>

      <div className="grid g4">
        <DashStat i={0} k={t('dash.stat.value')} n={p ? Number(p.value) / 1e6 : null} loading={portfolio.isLoading} format={money} sub={p?.dayChangePct != null ? <Trend pct={p.dayChangePct}>{t('common.today', { pct: pct(p.dayChangePct) })}</Trend> : undefined} />
        <DashStat i={1} k={t('dash.stat.pnl')} n={p ? Number(p.pnl) / 1e6 : null} loading={portfolio.isLoading} format={money} tone={p ? Math.sign(Number(p.pnl)) : 0} sub={p?.pnlPct != null ? <Trend pct={p.pnlPct}>{pct(p.pnlPct)}</Trend> : undefined} />
        <DashStat i={2} k={t('dash.stat.invested')} n={portfolio.data ? Number(portfolio.data.invested) / 1e6 : null} loading={portfolio.isLoading} format={money} />
        <DashStat i={3} k={t('dash.stat.openSeats')} n={portfolio.data?.openSeats ?? null} loading={portfolio.isLoading} format={(n) => String(Math.round(n))} />
      </div>

      <div className="dash-cols">
      <div className="dash-main">
      <div className="sec"><h2>{t('dash.squads.title')}</h2><Link href="/squads">{t('dash.squads.all')}</Link></div>
      <div className="card flat">
        {squads.isLoading && <div style={{ padding: 18 }}><Skel h={100} /></div>}
        {squads.data?.length === 0 && <div className="empty">{t('dash.squads.empty')}</div>}
        {squads.data?.map((s, i) => {
          const stock = stockOf(s.stock);
          const filled = s.seatsTaken / s.seats;
          return (
            <Link key={s.id} href={`/squads/${s.code ?? s.id}`} className="row dash-row" style={{ '--i': i } as React.CSSProperties}>
              <Logo icon={stock.icon} symbol={stock.symbol} />
              <div className="col">
                <div className="t">{t('common.seatPrice', { symbol: stock.symbol ?? t('common.stock'), price: usdc(s.seatPrice, 0) })}</div>
                <div className="s">{t('common.seats', { taken: s.seatsTaken, total: s.seats })} · {timeLeft(s.deadline, t)}</div>
                {/* Fills from empty on arrival; nearly full squads glow, since they are about to buy. */}
                <div className={`bar dash-bar ${filled >= 0.8 ? 'nearly' : ''}`}><i style={{ width: `${filled * 100}%` }} /></div>
              </div>
            </Link>
          );
        })}
      </div>

      <div className="sec"><h2>{t('dash.hot.title')}</h2><Link href="/stocks">{t('dash.hot.all')}</Link></div>
      <div className="card flat">
        {stocks.isLoading && <div style={{ padding: 18 }}><Skel h={160} /></div>}
        {(stocks.isError && !stocks.data) && <div style={{ padding: 14 }}><LoadError error={stocks.error} onRetry={() => void stocks.refetch()} /></div>}
        {!stocks.isLoading && !stocks.isError && hot.length === 0 && <div style={{ padding: 18, color: 'var(--mute)' }}>{t('dash.hot.empty')}</div>}
        {hot.map((s, i) => <div key={s.address} className="dash-row" style={{ '--i': i } as React.CSSProperties}><StockRow s={s} /></div>)}
      </div>
      </div>
      {address && (
        <aside className="dash-side">
          {!user && <SetUpProfile />}
          <WalletCard address={address} />
        </aside>
      )}
      </div>
    </div>
  );
}

const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * A headline number: rises in with the others one after another, counts up to its value, and lights up softly
 * under the cursor. `tone` tints profit green and loss red.
 */
function DashStat({ i, k, n, loading, format, sub, tone = 0 }: { i: number; k: string; n: number | null; loading: boolean; format: (n: number) => string; sub?: React.ReactNode; tone?: number }) {
  return (
    <div className={`card stat glow-card ${tone > 0 ? 'is-up' : tone < 0 ? 'is-down' : ''}`} style={{ '--i': i } as React.CSSProperties} onPointerMove={trackGlow}>
      <div className="k">{k}</div>
      <div className="v num">{n != null ? <CountUp value={n} format={format} /> : loading ? <span className="dash-dots" aria-label="…"><i /><i /><i /></span> : format(0)}</div>
      {sub && <div className="s">{sub}</div>}
    </div>
  );
}

/** A change with an arrow that points its way and its own colour. */
function Trend({ pct: value, children }: { pct: number; children: React.ReactNode }) {
  const up = value >= 0;
  return (
    <span className={`dash-trend ${up ? 'up' : 'down'}`}>
      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden><path d={up ? 'M5 1.5L9 7.5H1z' : 'M5 8.5L1 2.5h8z'} fill="currentColor" /></svg>
      {children}
    </span>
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
    <section className="card wallet-card glow-card" onPointerMove={trackGlow}>
      <div className="wallet-top">
        <span className="wallet-mark" aria-hidden />
        <div className="wallet-id">
          <button type="button" className="wallet-addr" onClick={copy} title={t('dash.wallet.copy')}>
            {short}
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              {copied ? <path className="dash-tick" d="M20 6L9 17l-5-5" /> : <><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 012-2h9" /></>}
            </svg>
          </button>
          <span className="wallet-sub">{copied ? t('dash.wallet.copied') : t('dash.wallet.title')}</span>
        </div>
      </div>
      <p className="wallet-body">{t('dash.wallet.body')}</p>
      <div className="wallet-actions">
        <button type="button" className="btn sm" onClick={() => setWithdrawing(true)}>{t('withdraw.title')}</button>
        <a className="wallet-link" href={`https://basescan.org/address/${address}`} target="_blank" rel="noreferrer">
          {t('dash.wallet.view')}
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M7 17L17 7M8 7h9v9" /></svg>
        </a>
      </div>
      {withdrawing && <WithdrawModal address={address} onClose={() => setWithdrawing(false)} />}
    </section>
  );
}

/** Withdraw in its own window over the page. */
function WithdrawModal({ address, onClose }: { address: string; onClose: () => void }) {
  const t = useT();
  return (
    <PopWindow title={t('withdraw.title')} sub={t('withdraw.sub')} closeLabel={t('withdraw.cancel')} onClose={onClose}>
      <Withdraw address={address} onDone={onClose} />
    </PopWindow>
  );
}

/**
 * A signed-in wallet with no profile yet (a browser wallet that never went through the app): the same setup the
 * app's onboarding has, as a card that opens it again. The layout's ProfileSetupHost opens it by itself on sign-in.
 */
function SetUpProfile() {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <section className="card wallet-card pf-prompt">
      <div className="wallet-top">
        <UserAvatar avatar="pfp-01" name="" size={40} />
        <div className="wallet-id">
          <b>{t('profile.setUp')}</b>
          <span className="wallet-sub">{t('profile.noneSub')}</span>
        </div>
      </div>
      <button type="button" className="btn sm" onClick={() => setOpen(true)}>{t('profile.setUp')}</button>
      {open && (
        <PopWindow title={t('profile.setUp')} sub={t('profile.sub')} closeLabel={t('withdraw.cancel')} onClose={() => setOpen(false)}>
          <ProfileForm onSaved={() => setOpen(false)} />
        </PopWindow>
      )}
    </section>
  );
}
