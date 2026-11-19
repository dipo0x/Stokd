'use client';

import { dollarsFromUnits, left, money, spark, tickerOf, type LSquad, type LStock } from '@/lib/landing';
import { logoSrc } from '@/lib/logo';

const colorOf = (t: string) => {
  let h = 0x811c9dc5;
  for (const c of t) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0;
  return Math.round(((h * 0.618033988749895) % 1) * 360) % 360;
};

function Logo({ s }: { s: LStock }) {
  const t = tickerOf(s.symbol);
  return s.icon ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img className="lp-logo" src={logoSrc(s.icon)} alt="" />
  ) : (
    <span className="lp-logo" style={{ background: `hsl(${colorOf(t)} 60% 38%)` }}>{t[0]}</span>
  );
}

function Tabs({ active }: { active: number }) {
  const icons = [
    'M3 10l9-7 9 7v10a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z',
    'M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2M9 11a4 4 0 100-8 4 4 0 000 8zM23 21v-2a4 4 0 00-3-3.9M16 3.1a4 4 0 010 7.8',
    'M23 6l-9.5 9.5-5-5L1 18M17 6h6v6',
    'M21 12A9 9 0 1112 3v9z M15 3.5A9 9 0 0121 9h-6z',
  ];
  const on = active + 1; // tabs are Home, Squads, Stocks, Portfolio; the tour starts at Squads
  return (
    <div className="lp-tabs">
      {icons.map((d, i) => (
        <i key={i} className={i === on ? 'on' : ''}>
          <svg viewBox="0 0 24 24"><path d={d} /></svg>
        </i>
      ))}
    </div>
  );
}

function SquadsScreen({ squads }: { squads: LSquad[] }) {
  return (
    <>
      <div className="lp-s-head"><b>Squads</b></div>
      <div className="lp-chips"><span className="on">All</span><span>Weekly</span><span>Baskets</span></div>
      {squads.length === 0 && (
        <div className="lp-card lp-card-empty">
          <b>No squads filling right now</b>
          <small>Start one from any stock. Your friends get a link.</small>
          <div className="lp-seats">{[0, 1, 2, 3, 4].map((i) => <i key={i} />)}</div>
        </div>
      )}
      {squads.slice(0, 3).map((q) => {
        const t = tickerOf(q.stock.symbol);
        return (
          <div key={q.id} className="lp-card" style={{ ['--h' as string]: colorOf(t) }}>
            <div className="lp-card-top">
              <span className="lp-logo" style={{ background: `hsl(${colorOf(t)} 60% 38%)` }}>{t[0]}</span>
              <div><b>{t} squad</b><small>{dollarsFromUnits(q.seatPrice)} a seat</small></div>
              <em>{left(q.deadline).replace(' left', '')}</em>
            </div>
            <div className="lp-bar"><i style={{ width: `${Math.max(6, (q.seatsTaken / q.seats) * 100)}%` }} /></div>
          </div>
        );
      })}
    </>
  );
}

function StocksScreen({ stocks }: { stocks: LStock[] }) {
  return (
    <>
      <div className="lp-s-head"><b>Stocks</b></div>
      <div className="lp-search">Search stocks and people</div>
      {stocks.slice(0, 5).map((s) => {
        const c = s.price!.change24hPct!;
        return (
          <div key={s.address} className="lp-row">
            <Logo s={s} />
            <div className="lp-col"><b>{tickerOf(s.symbol)}</b><small>{s.name}</small></div>
            <svg className="lp-spark" viewBox="0 0 80 26"><path d={spark(s.price!.spark)} stroke={c >= 0 ? '#2fd574' : '#ff4d4f'} /></svg>
            <div className="lp-px"><b>{money(Number(s.price!.value))}</b><small style={{ color: c >= 0 ? '#2fd574' : '#ff4d4f' }}>{c >= 0 ? '+' : ''}{c.toFixed(2)}%</small></div>
          </div>
        );
      })}
    </>
  );
}

function PortfolioScreen() {
  return (
    <>
      <div className="lp-s-head"><b>Portfolio</b></div>
      <div className="lp-big">$0<span>.00</span></div>
      <div className="lp-chips2"><span>Cash</span><span>Stocks</span></div>
      <div className="lp-card lp-card-empty">
        <b>Yours shows up here</b>
        <small>Join a squad and your shares land in your own wallet.</small>
      </div>
    </>
  );
}

function LockScreen() {
  return (
    <div className="lp-lock">
      <i className="lp-mark" />
      <b>Sign in to Stokd</b>
      <small>Face ID makes your wallet. Nothing to write down.</small>
      <span className="lp-faceid">
        <svg viewBox="0 0 24 24"><path d="M4 8V6a2 2 0 012-2h2M16 4h2a2 2 0 012 2v2M4 16v2a2 2 0 002 2h2M16 20h2a2 2 0 002-2v-2M9 9v1M15 9v1M12 9v4h-1M9 15.5c.8.7 1.8 1 3 1s2.2-.3 3-1" /></svg>
        Continue with Face ID
      </span>
    </div>
  );
}

/** A phone built in HTML from the real API data, so it never goes out of date. Steps 0–2 are the tour; 3 is the sign-in screen. */
export function Phone({ step, stocks, squads }: { step: number; stocks: LStock[]; squads: LSquad[] }) {
  return (
    <div className="lp-phone" aria-hidden="true">
      <div className="lp-island" />
      <div className="lp-screen">
        <div className={`lp-pane ${step === 0 ? 'on' : ''}`}><SquadsScreen squads={squads} /></div>
        <div className={`lp-pane ${step === 1 ? 'on' : ''}`}><StocksScreen stocks={stocks} /></div>
        <div className={`lp-pane ${step === 2 ? 'on' : ''}`}><PortfolioScreen /></div>
        <div className={`lp-pane ${step === 3 ? 'on' : ''}`}><LockScreen /></div>
      </div>
      {step < 3 && <Tabs active={step} />}
    </div>
  );
}
