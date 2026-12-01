'use client';

/**
 * The admin dashboard's frame: the sign-in (the ordinary Stokd sign-in, then the API decides whether this account is
 * an admin), the side navigation and the top bar. Nothing in here is trusted for access: every /v1/admin call is
 * checked on the server.
 */
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';

import { Icon } from '@/components/Icon';
import { Mark } from '@/components/Mark';
import { SignInMenu } from '@/components/SignInMenu';
import { ThemeToggle } from '@/components/ThemeToggle';
import { UserAvatar } from '@/components/UserAvatar';
import { adminApi } from '@/lib/adminApi';
import { API_URL, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { shortAddr } from './bits';
import { UserPanelHost } from './UserPanel';

const NAV = [
  { href: '/admin', label: 'Overview', icon: 'home' },
  { href: '/admin/users', label: 'Users', icon: 'users' },
  { href: '/admin/squads', label: 'Squads', icon: 'pie' },
  { href: '/admin/seats', label: 'Seats', icon: 'seat' },
  { href: '/admin/orders', label: 'Orders', icon: 'receipt' },
  { href: '/admin/stocks', label: 'Stocks', icon: 'chart' },
  { href: '/admin/agents', label: 'AI apps', icon: 'spark' },
  { href: '/admin/system', label: 'System', icon: 'server' },
];

function Gate({ children }: { children: ReactNode }) {
  return (
    <div className="ad-gate">
      <div className="ad-gate-card">
        <div className="ad-gate-brand">
          <Mark size={22} />
          Stokd <span>Admin</span>
        </div>
        {children}
      </div>
    </div>
  );
}

export function AdminShell({ children }: { children: ReactNode }) {
  const { status, address, user, signOut } = useAuth();
  const path = usePathname();
  const [menu, setMenu] = useState(false);
  const me = useQuery({
    queryKey: ['admin', 'me', address],
    queryFn: adminApi.me,
    enabled: status === 'in',
    retry: (n, err) => !(err instanceof ApiError && (err.status === 403 || err.status === 401)) && n < 2,
    staleTime: 5 * 60_000,
  });
  useEffect(() => setMenu(false), [path]);

  if (status === 'loading' || (status === 'in' && me.isLoading)) {
    return (
      <Gate>
        <div className="ad-gate-wait">
          <span className="ad-spin">
            <Icon name="refresh" size={20} />
          </span>
          Checking your access…
        </div>
      </Gate>
    );
  }

  if (status === 'out') {
    return (
      <Gate>
        <h1>Sign in to the admin dashboard</h1>
        <p>Use your Stokd account. Only accounts set as admins on the server get in.</p>
        <div className="ad-gate-signin">
          <SignInMenu />
        </div>
      </Gate>
    );
  }

  if (me.isError) {
    const denied = me.error instanceof ApiError && me.error.status === 403;
    return (
      <Gate>
        <h1>{denied ? 'This account isn’t an admin' : 'Couldn’t check your access'}</h1>
        <p>
          {denied ? (
            <>
              You’re signed in as <b className="mono">{shortAddr(address)}</b>. To let it in, add this wallet to <code>ADMIN_ADDRESSES</code>, or its email to{' '}
              <code>ADMIN_EMAILS</code>, on the API server.
            </>
          ) : (
            <>
              {me.error instanceof Error ? me.error.message : 'Something went wrong'} ({API_URL.replace(/^https?:\/\//, '')})
            </>
          )}
        </p>
        <div className="ad-gate-actions">
          {!denied && (
            <button type="button" className="ad-btn" onClick={() => void me.refetch()}>
              Try again
            </button>
          )}
          <button type="button" className="ad-btn ghost" onClick={signOut}>
            Sign out
          </button>
        </div>
      </Gate>
    );
  }

  const current = NAV.slice().reverse().find((n) => (n.href === '/admin' ? path === '/admin' : path.startsWith(n.href))) ?? NAV[0]!;

  return (
    <UserPanelHost>
      <div className={`ad-shell ${menu ? 'menu-open' : ''}`}>
        <nav className="ad-side" aria-label="Admin">
          <div className="ad-brand">
            <Mark size={20} />
            Stokd <span>Admin</span>
          </div>
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className={`ad-nav ${current.href === n.href ? 'on' : ''}`} aria-current={current.href === n.href ? 'page' : undefined}>
              <Icon name={n.icon} size={18} />
              {n.label}
            </Link>
          ))}
          <div className="ad-grow" />
          <Link href="/dashboard" className="ad-nav">
            <Icon name="back" size={18} />
            Back to Stokd
          </Link>
          <button type="button" className="ad-nav" onClick={signOut}>
            <Icon name="out" size={18} />
            Sign out
          </button>
        </nav>
        <div className="ad-main">
          <header className="ad-top">
            <button type="button" className="ad-burger" onClick={() => setMenu((v) => !v)} aria-label="Menu" aria-expanded={menu}>
              <Icon name="sliders" size={18} />
            </button>
            <h1>{current.label}</h1>
            <div className="ad-top-tools">
              <span className="ad-live" title="Live data from the API">
                <i />
                {API_URL.replace(/^https?:\/\//, '')}
              </span>
              <ThemeToggle />
              <span className="ad-me" title={address ?? ''}>
                <UserAvatar avatar={user?.avatar} name={user?.handle ?? 'A'} size={32} />
                <span>
                  <b>{user?.handle ? `@${user.handle}` : 'Admin'}</b>
                  <small className="mono">{shortAddr(me.data?.address ?? address)}</small>
                </span>
              </span>
            </div>
          </header>
          <main className="ad-content">{children}</main>
        </div>
        {menu && <div className="ad-scrim" onClick={() => setMenu(false)} />}
      </div>
    </UserPanelHost>
  );
}
