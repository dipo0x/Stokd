import Link from 'next/link';

import { dollarsFromUnits, left, money, spark, tickerOf, type LSquad, type LStock } from '@/lib/landing';

export function OpenSquads({ squads }: { squads: LSquad[] }) {
  return (
    <section className="lp-sec">
      <div className="lp-sec-head"><h2>Squads filling now</h2><Link href="/dashboard">See all</Link></div>
      {squads.length === 0 ? (
        <div className="lp-empty">
          <b>No squads are filling right now.</b>
          <span>Be the first. Pick a stock, set the seats, send the link.</span>
          <Link href="/dashboard" className="lp-btn dark">Start a squad</Link>
        </div>
      ) : (
        <div className="lp-grid3">
          {squads.map((q) => (
            <Link key={q.id} href={`/s/${q.id}`} className="lp-sq">
              <div className="lp-sq-top"><b>{tickerOf(q.stock.symbol)}</b><em>{left(q.deadline)}</em></div>
              <div className="lp-bar"><i style={{ width: `${Math.max(6, (q.seatsTaken / q.seats) * 100)}%` }} /></div>
              <div className="lp-sq-foot"><span>{q.seatsTaken}/{q.seats} seats</span><span>{dollarsFromUnits(q.seatPrice)} each</span></div>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}

export function HotStocks({ stocks }: { stocks: LStock[] }) {
  if (!stocks.length) return null;
  return (
    <section className="lp-sec">
      <div className="lp-sec-head"><h2>Hot stocks</h2><Link href="/dashboard">Browse all</Link></div>
      <div className="lp-grid3">
        {stocks.slice(0, 6).map((s) => {
          const c = s.price!.change24hPct!;
          const color = c >= 0 ? '#2fd574' : '#ff4d4f';
          return (
            <div key={s.address} className="lp-stock">
              <div className="lp-stock-top">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {s.icon ? <img className="lp-logo" src={s.icon} alt="" /> : <span className="lp-logo">{tickerOf(s.symbol)[0]}</span>}
                <div><b>{tickerOf(s.symbol)}</b><small>{s.name}</small></div>
              </div>
              <svg className="lp-spark-lg" viewBox="0 0 80 26" preserveAspectRatio="none"><path d={spark(s.price!.spark)} stroke={color} /></svg>
              <div className="lp-stock-foot"><b>{money(Number(s.price!.value))}</b><em style={{ color }}>{c >= 0 ? '+' : ''}{c.toFixed(2)}%</em></div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function How() {
  const steps = [
    ['01', 'Pick a stock', 'Real US stocks, tokenized on Base and priced from live feeds.'],
    ['02', 'Start a squad', 'Choose the seats and the deadline. Share one link.'],
    ['03', 'Everyone buys in', 'Each seat is paid in USDC. The squad fills, the purchase happens once.'],
    ['04', 'Shares in your wallet', 'Yours alone, with a passkey. If the squad does not fill, seats are refunded.'],
  ];
  return (
    <section className="lp-sec">
      <div className="lp-sec-head"><h2>How it works</h2></div>
      <div className="lp-grid4">
        {steps.map(([n, t, b]) => (
          <div key={n} className="lp-step"><i>{n}</i><b>{t}</b><span>{b}</span></div>
        ))}
      </div>
    </section>
  );
}

export function Footer() {
  return (
    <footer className="lp-foot">
      <div><b>Stokd</b><span>Own stocks with your people. Built on Base.</span></div>
      <small>
        Tokenized stocks track a company’s price. They give no ownership or voting rights in the company. Stokd is not
        affiliated with, or endorsed by, Base, Coinbase, or any listed company. Nothing here is investment advice.
      </small>
    </footer>
  );
}
