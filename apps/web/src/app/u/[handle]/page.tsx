import '../../agents.css';

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { Mark } from '@/components/Mark';
import { dollarsFromUnits, portfolioByHandle, tickerOf } from '@/lib/landing';

export const revalidate = 60;

type Props = { params: Promise<{ handle: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { handle } = await params;
  return { title: `@${handle} on Stokd`, description: `@${handle}'s tokenized stocks, bought together with friends on Stokd.` };
}

/** The page a shared portfolio link opens: who, what they hold through squads, and how it's doing. */
export default async function PublicPortfolio({ params }: Props) {
  const { handle } = await params;
  const p = await portfolioByHandle(handle.replace(/^@/, '').toLowerCase());
  if (!p) notFound();
  if (p.private) {
    return (
      <main className="o">
        <header className="o-nav">
          <Link href="/" className="o-brand"><Mark />Stokd</Link>
          <Link href="/dashboard" className="o-btn sm">Open app</Link>
        </header>
        <section className="o-hero" style={{ paddingBottom: 24 }}>
          <div className="o-chip"><i />Portfolio</div>
          <h1>@{p.user.handle}</h1>
          <p>This portfolio is private.</p>
        </section>
        <div style={{ textAlign: 'center', marginTop: 8, paddingBottom: 80 }}>
          <Link href="/" className="o-link">Buy stocks with your people on Stokd</Link>
        </div>
      </main>
    );
  }
  const perf = p.performance;
  const invested = Number(p.invested);
  const squads = p.holdings.reduce((n, h) => n + h.squads, 0);
  const up = (perf ? Number(perf.pnl) : 0) >= 0;
  return (
    <main className="o">
      <header className="o-nav">
        <Link href="/" className="o-brand"><Mark />Stokd</Link>
        <Link href="/dashboard" className="o-btn sm">Open app</Link>
      </header>
      <section className="o-hero" style={{ paddingBottom: 24 }}>
        <div className="o-chip"><i />Portfolio</div>
        <h1>@{p.user.handle}</h1>
        <p>
          {perf ? dollarsFromUnits(perf.value) : dollarsFromUnits(p.invested)} in tokenized stocks across {squads} {squads === 1 ? 'squad' : 'squads'}
          {perf ? (
            <>
              {' · '}
              <span style={{ color: up ? 'var(--up)' : 'var(--down)' }}>
                {up ? '+' : '−'}
                {dollarsFromUnits(String(Math.abs(Number(perf.pnl))))} all time
              </span>
            </>
          ) : null}
        </p>
      </section>
      <section style={{ maxWidth: 620, margin: '0 auto', padding: '0 16px 80px' }}>
        <div className="o-panel">
          <div className="o-panel-head"><span className="eyebrow">Holdings</span><span className="o-dim">{p.openSeats} filling</span></div>
          {p.holdings.length === 0 && <div className="o-squad o-dim">Nothing held yet. Shares land here once a squad fills.</div>}
          {p.holdings.map((h) => {
            const pct = invested > 0 ? (Number(h.invested) / invested) * 100 : 0;
            return (
              <Link key={h.stock} href={`/stocks/${h.stock}`} className="o-squad">
                <div className="o-sq-top"><b>{tickerOf(h.symbol)}</b><span>{dollarsFromUnits(h.invested)}</span></div>
                <div className="o-seats"><i className="on" style={{ flex: `0 0 ${Math.max(pct, 3)}%` }} /></div>
                <div className="o-sq-foot"><span>{h.name}</span><span>{pct.toFixed(0)}% · {h.squads} {h.squads === 1 ? 'squad' : 'squads'}</span></div>
              </Link>
            );
          })}
        </div>
        <div style={{ textAlign: 'center', marginTop: 32 }}>
          <Link href="/" className="o-link">Buy stocks with your people on Stokd</Link>
        </div>
      </section>
    </main>
  );
}
