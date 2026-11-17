'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Icon } from '@/components/Icon';
import { Change, Logo, Skel } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { short, usdc } from '@/lib/format';

const NAV = [
  { href: '/dashboard', label: 'Dashboard', icon: 'home' },
  { href: '/stocks', label: 'Stocks', icon: 'chart' },
  { href: '/squads', label: 'Squads', icon: 'users' },
  { href: '/portfolio', label: 'Portfolio', icon: 'pie' },
  { href: '/sponsor', label: 'Sponsor', icon: 'bolt' },
];

function Login() {
  const { signIn, signingIn, error } = useAuth();
  return (
    <div className="login">
      <div className="box">
        <div className="brand" style={{ padding: 0, marginBottom: 28 }}><i />Stokd</div>
        <h1>Buy stocks with <b>your people.</b></h1>
        <p>Tokenized stocks, bought together, held in your own wallet. Sign in with your Base passkey.</p>
        <button className="btn" onClick={signIn} disabled={signingIn}>{signingIn ? 'Waiting for your passkey…' : 'Continue with passkey'}</button>
        {error && <div className="err">{error}</div>}
      </div>
    </div>
  );
}

function Rail() {
  const { address, user, signOut } = useAuth();
  const balance = useQuery({ queryKey: ['balance'], queryFn: api.balance, refetchInterval: 30_000 });
  const stocks = useQuery({ queryKey: ['stocks'], queryFn: api.stocks });
  const movers = (stocks.data ?? [])
    .filter((s) => s.price?.change24hPct != null)
    .sort((a, b) => Math.abs(b.price!.change24hPct!) - Math.abs(a.price!.change24hPct!))
    .slice(0, 6);
  return (
    <aside className="rail">
      <div className="card">
        <div className="s">Cash · USDC</div>
        <div className="t num" style={{ fontSize: 28, fontWeight: 800, marginTop: 6, letterSpacing: '-0.04em' }}>
          {balance.data != null ? usdc(balance.data) : '–'}
        </div>
        <div className="s" style={{ marginTop: 10 }}>{user?.handle ? `@${user.handle}` : ''} {address ? short(address) : ''}</div>
      </div>
      <div className="card flat">
        <div style={{ padding: '14px 18px' }}><h2>Biggest movers</h2></div>
        {stocks.isLoading && <div style={{ padding: 18 }}><Skel h={120} /></div>}
        {movers.map((s) => (
          <Link key={s.address} className="row" href={`/stocks/${s.address}`}>
            <Logo icon={s.icon} symbol={s.symbol} />
            <div className="col"><div className="t">{s.symbol}</div></div>
            <Change value={s.price!.change24hPct} />
          </Link>
        ))}
      </div>
      <button className="nav" onClick={signOut}><Icon name="out" />Sign out</button>
    </aside>
  );
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const { status } = useAuth();
  const path = usePathname();
  const stocks = useQuery({ queryKey: ['stocks'], queryFn: api.stocks, enabled: status === 'in' });
  if (status === 'loading') return <div className="login"><div className="skel" style={{ width: 160, height: 24 }} /></div>;
  if (status === 'out') return <Login />;
  const ticks = (stocks.data ?? []).filter((s) => s.price).slice(0, 24);
  return (
    <div className="shell">
      <nav className="side">
        <div className="brand"><i />Stokd</div>
        {NAV.map((n) => (
          <Link key={n.href} href={n.href} className={`nav ${path.startsWith(n.href) ? 'on' : ''}`}><Icon name={n.icon} />{n.label}</Link>
        ))}
      </nav>
      <main className="main">
        {ticks.length > 0 && (
          <div className="ticker"><div>
            {[...ticks, ...ticks].map((s, i) => (
              <Link key={i} href={`/stocks/${s.address}`} className="tk"><span>{s.symbol}</span><span className="num">${Number(s.price!.value).toFixed(2)}</span><Change value={s.price!.change24hPct} /></Link>
            ))}
          </div></div>
        )}
        {children}
      </main>
      <Rail />
    </div>
  );
}
