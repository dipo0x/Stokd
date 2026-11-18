'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Icon } from '@/components/Icon';
import { Change, Logo, Skel } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { short, usdc } from '@/lib/format';
import { Mark } from '@/components/Mark';
import { ThemeToggle } from '@/components/ThemeToggle';
import { LanguageMenu } from '@/components/LanguageMenu';
import { useT, type Key } from '@/lib/i18n';

const NAV: { href: string; label: Key; icon: string }[] = [
  { href: '/dashboard', label: 'nav.dashboard', icon: 'home' },
  { href: '/ask', label: 'nav.ask', icon: 'chat' },
  { href: '/agents', label: 'nav.agents', icon: 'spark' },
  { href: '/stocks', label: 'nav.stocks', icon: 'chart' },
  { href: '/squads', label: 'nav.squads', icon: 'users' },
  { href: '/portfolio', label: 'nav.portfolio', icon: 'pie' },
  { href: '/sponsor', label: 'nav.sponsor', icon: 'gift' },
];

function Login() {
  const { signIn, signingIn, error } = useAuth();
  const t = useT();
  return (
    <div className="login">
      <div className="box">
        <div className="brand" style={{ padding: 0, marginBottom: 28 }}><Mark size={22} />Stokd</div>
        <h1>{t('login.title1')} <b>{t('login.title2')}</b></h1>
        <p>{t('login.body')}</p>
        <button className="btn" onClick={signIn} disabled={signingIn}>{signingIn ? t('login.waiting') : t('login.cta')}</button>
        {error && <div className="err">{error}</div>}
      </div>
    </div>
  );
}

function Rail() {
  const { address, user, signOut } = useAuth();
  const t = useT();
  const balance = useQuery({ queryKey: ['balance'], queryFn: api.balance, refetchInterval: 30_000 });
  const stocks = useQuery({ queryKey: ['stocks'], queryFn: api.stocks });
  const movers = (stocks.data ?? [])
    .filter((s) => s.price?.change24hPct != null)
    .sort((a, b) => Math.abs(b.price!.change24hPct!) - Math.abs(a.price!.change24hPct!))
    .slice(0, 6);
  return (
    <aside className="rail">
      <div className="rail-head" aria-hidden />
      <div className="card">
        <div className="s">{t('rail.cash')}</div>
        <div className="t num" style={{ fontSize: 28, fontWeight: 800, marginTop: 6, letterSpacing: '-0.04em' }}>
          {balance.data != null ? usdc(balance.data) : '–'}
        </div>
        <div className="s" style={{ marginTop: 10 }}>{user?.handle ? `@${user.handle}` : ''} {address ? short(address) : ''}</div>
      </div>
      <div className="card flat">
        <div style={{ padding: '14px 18px' }}><h2>{t('rail.movers')}</h2></div>
        {stocks.isLoading && <div style={{ padding: 18 }}><Skel h={120} /></div>}
        {movers.map((s) => (
          <Link key={s.address} className="row" href={`/stocks/${s.address}`}>
            <Logo icon={s.icon} symbol={s.symbol} />
            <div className="col"><div className="t">{s.symbol}</div></div>
            <Change value={s.price!.change24hPct} />
          </Link>
        ))}
      </div>
      <button className="nav" onClick={signOut}><Icon name="out" />{t('rail.signout')}</button>
    </aside>
  );
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const { status, user } = useAuth();
  const t = useT();
  const path = usePathname();
  const stocks = useQuery({ queryKey: ['stocks'], queryFn: api.stocks, enabled: status === 'in' });
  if (status === 'loading') return <div className="login"><div className="skel" style={{ width: 160, height: 24 }} /></div>;
  if (status === 'out') return <Login />;
  const ticks = (stocks.data ?? []).filter((s) => s.price).slice(0, 24);
  return (
    <div className="shell">
      <nav className="side">
        <div className="brand"><Mark size={22} />Stokd</div>
        {NAV.map((n) => (
          <Link key={n.href} href={n.href} title={t(n.label)} className={`nav ${path.startsWith(n.href) ? 'on' : ''}`}><Icon name={n.icon} />{t(n.label)}</Link>
        ))}
      </nav>
      <main className="main">
        <header className="topbar">
          <h1 className="topbar-title">{t((NAV.find((n) => path.startsWith(n.href)) ?? NAV[0]!).label)}</h1>
          <div className="topbar-tools">
          <ThemeToggle />
          <LanguageMenu />
          <Link href="/ask" className="ask-pill">
            <span className="ask-pill-mark" aria-hidden><Mark size={13} /></span>
            {t('nav.ask')}
          </Link>
          <Link href="/portfolio" className="avatar" aria-label={t('top.profile')} title={user?.handle ? `@${user.handle}` : t('top.profile')}>
            {(user?.handle ?? 'S').charAt(0).toUpperCase()}
          </Link>
          </div>
        </header>
        {ticks.length > 0 && (
          <div className="ticker">
            <div>
              {[...ticks, ...ticks].map((s, i) => (
                <Link key={i} href={`/stocks/${s.address}`} className="tk">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {s.icon && <img className="tk-logo" src={s.icon} alt="" />}
                  <span>{s.symbol.replace(/c$/, '')}</span>
                  <span className="num">${Number(s.price!.value).toFixed(2)}</span>
                  <Change value={s.price!.change24hPct} />
                </Link>
              ))}
            </div>
          </div>
        )}
        {children}
      </main>
      <Rail />
    </div>
  );
}
