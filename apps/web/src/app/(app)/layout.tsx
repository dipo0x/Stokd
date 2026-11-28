'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { PopWindow } from '@/components/PopWindow';
import { ProfileForm } from '@/components/ProfileForm';
import { Icon } from '@/components/Icon';
import { Change } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { usdc } from '@/lib/format';
import { Mark } from '@/components/Mark';
import { ThemeToggle } from '@/components/ThemeToggle';
import { UserAvatar } from '@/components/UserAvatar';
import { LanguageMenu } from '@/components/LanguageMenu';
import { useT, type Key } from '@/lib/i18n';
import { AskPanel, useAskOpen } from '@/components/AskPanel';
import { SignInMenu } from '@/components/SignInMenu';
import { ResidenceHost } from '@/components/Residence';
import { NavProgress } from '@/components/NavProgress';
import { LogoImg } from '@/components/LogoImg';

const NAV: { href: string; label: Key; icon: string }[] = [
  { href: '/dashboard', label: 'nav.dashboard', icon: 'home' },
  { href: '/agents', label: 'nav.agents', icon: 'spark' },
  { href: '/stocks', label: 'nav.stocks', icon: 'chart' },
  { href: '/squads', label: 'nav.squads', icon: 'users' },
  { href: '/portfolio', label: 'nav.portfolio', icon: 'pie' },
  { href: '/activity', label: 'nav.activity', icon: 'activity' },
  { href: '/calendar', label: 'nav.calendar', icon: 'calendar' },
  { href: '/sponsor', label: 'nav.sponsor', icon: 'gift' },
];
const SETTINGS = { href: '/settings', label: 'nav.settings' as Key, icon: 'settings' };

function Login() {
  const t = useT();
  return (
    <div className="login">
      <div className="box si-box">
        <div className="brand" style={{ padding: 0, marginBottom: 24 }}><Mark size={22} />Stokd</div>
        <h1>{t('login.title1')} <b>{t('login.title2')}</b></h1>
        <p>{t('login.body')}</p>
        <SignInMenu />
      </div>
    </div>
  );
}

/**
 * Signed in but no profile yet: the profile setup opens at once, on whatever page the sign-in landed on. Once per
 * signed-in wallet per page load; closed, it stays reachable from the dashboard card and Settings.
 */
function ProfileSetupHost() {
  const t = useT();
  const { user, address } = useAuth();
  const [askedFor, setAskedFor] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  if (!user && address && askedFor !== address) {
    setAskedFor(address);
    setOpen(true);
  }
  if (!open || user) return null;
  return (
    <PopWindow title={t('profile.setUp')} sub={t('profile.sub')} closeLabel={t('withdraw.cancel')} onClose={() => setOpen(false)}>
      <ProfileForm onSaved={() => setOpen(false)} />
    </PopWindow>
  );
}

/** The last cash balance seen, so the top bar never opens on a dash. Cleared on sign-out (auth.tsx). */
const BALANCE_KEY = 'stokd:balance';

function savedBalance(address: string | null): string | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(BALANCE_KEY) ?? 'null') as { address: string; usdc: string } | null;
    return saved && address && saved.address === address.toLowerCase() ? saved.usdc : undefined;
  } catch {
    return undefined;
  }
}

function saveBalance(address: string | null, usdc: string) {
  if (!address) return;
  try {
    localStorage.setItem(BALANCE_KEY, JSON.stringify({ address: address.toLowerCase(), usdc }));
  } catch {}
}

/** Cash in the wallet, in the top bar (it used to sit in the right column, which is now Ask Stokd). */
function CashPill() {
  const t = useT();
  const { address } = useAuth();
  const balance = useQuery({
    queryKey: ['balance'],
    queryFn: async () => {
      const usdc = await api.balance();
      saveBalance(address, usdc);
      return usdc;
    },
    // The last balance this browser saw for this wallet shows at once; the live one replaces it underneath.
    placeholderData: () => savedBalance(address),
    refetchInterval: 30_000,
  });
  return (
    <Link href="/portfolio" className="cash-pill" title={t('rail.cash')}>
      <span className="num">{balance.data != null ? usdc(balance.data) : '–'}</span>
      <span className="cash-pill-unit">USDC</span>
    </Link>
  );
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const { status, user, signOut } = useAuth();
  const askOpen = useAskOpen();
  const t = useT();
  const path = usePathname();
  const stocks = useQuery({ queryKey: ['stocks'], queryFn: api.stocks, enabled: status === 'in' });
  if (status === 'loading') return <div className="login"><div className="skel" style={{ width: 160, height: 24 }} /></div>;
  if (status === 'out') return <Login />;
  const ticks = (stocks.data ?? []).filter((s) => s.price && s.buyable).slice(0, 24);
  return (
    <div className={`shell ${askOpen ? 'ask-open' : ''}`}>
      <nav className="side">
        <div className="brand"><Mark size={22} />Stokd</div>
        {NAV.map((n) => (
          <Link key={n.href} href={n.href} title={t(n.label)} className={`nav ${path.startsWith(n.href) ? 'on' : ''}`}><Icon name={n.icon} />{t(n.label)}</Link>
        ))}
        <div className="grow" />
        <Link href={SETTINGS.href} className={`nav ${path.startsWith(SETTINGS.href) ? 'on' : ''}`}><Icon name={SETTINGS.icon} />{t(SETTINGS.label)}</Link>
        <button className="nav" onClick={signOut}><Icon name="out" />{t('rail.signout')}</button>
      </nav>
      <main className="main">
        <header className="topbar">
          <h1 className="topbar-title">{t(([...NAV, SETTINGS].find((n) => path.startsWith(n.href)) ?? NAV[0]!).label)}</h1>
          <div className="topbar-tools">
          <ThemeToggle />
          <LanguageMenu />
          <CashPill />
          <Link href="/portfolio" className="avatar" aria-label={t('top.profile')} title={user?.handle ? `@${user.handle}` : t('top.profile')}>
            <UserAvatar avatar={user?.avatar} name={user?.handle ?? 'S'} size={40} />
          </Link>
          </div>
        </header>
        {ticks.length > 0 && (
          <div className="ticker">
            <div>
              {[...ticks, ...ticks].map((s, i) => (
                <Link key={i} href={`/stocks/${s.address}`} className="tk">
                  <LogoImg icon={s.icon} className="tk-logo" fallback={<span className="tk-logo tk-fb">{s.symbol.replace(/c$/, '').slice(0, 2)}</span>} />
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
      <AskPanel />
      {/* Where you live + "not a US person": opened by any Buy button or a 451 from the server. */}
      <ResidenceHost />
      <ProfileSetupHost />
      <NavProgress />
    </div>
  );
}
