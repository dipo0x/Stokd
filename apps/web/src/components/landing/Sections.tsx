import Link from 'next/link';

import { dollarsFromUnits, left, money, spark, tickerOf, type LSquad, type LStock } from '@/lib/landing';

import { Panel } from './Panel';
import { Phone } from './Phone';
import { TileBand } from './Ticker';

const explorer = (chainId: number) => (chainId === 8453 ? 'https://basescan.org' : 'https://sepolia.basescan.org');

function SquadCards({ squads, testnet }: { squads: LSquad[]; testnet: boolean }) {
  if (squads.length === 0) {
    return (
      <div className="lp-empty">
        <b>No squads are filling right now.</b>
        <span>Be the first. Pick a stock, set the seats, send the link.</span>
        <Link href="/dashboard" className="lp-btn solid">Start a squad</Link>
      </div>
    );
  }
  return (
    <div className="lp-cards">
      {squads.slice(0, 3).map((q) => {
        const t = tickerOf(q.stock.symbol);
        return (
          <Link key={q.id} href={`/s/${q.id}`} className="lp-sq">
            <div className="lp-sq-top">
              <div><b>{t}</b><small>{q.stock.name ?? 'Squad'} · {dollarsFromUnits(q.seatPrice)} a seat</small></div>
              <em>{left(q.deadline)}</em>
            </div>
            <div className="lp-seatrow" aria-label={`${q.seatsTaken} of ${q.seats} seats taken`}>
              {Array.from({ length: Math.min(q.seats, 12) }, (_, i) => <i key={i} className={i < q.seatsTaken ? 'on' : ''} />)}
            </div>
            <div className="lp-sq-foot">
              <span>{q.seatsTaken}/{q.seats} seats</span>
              <span>{testnet ? 'Test network' : 'Base'}</span>
            </div>
          </Link>
        );
      })}
    </div>
  );
}

export function Squads({ squads, testnet }: { squads: LSquad[]; testnet: boolean }) {
  return (
    <Panel
      id="squads"
      tone="dark"
      no="01"
      name="Squads"
      title={<>One purchase.<br />Everyone’s shares.</>}
      lead="Pick a stock, set the seats and the deadline, send one link. When the last seat is paid the squad buys once, and each person’s shares go to their own wallet."
      bullets={[
        ['One link does the chasing', 'Your friends open it, see the seats and the deadline, and pay for theirs in USDC.'],
        ['It buys once, on-chain', 'The squad contract on Base makes the purchase the moment the last seat fills.'],
        ['Not filled, fully refunded', 'If the deadline passes with seats empty, every seat goes back to its payer.'],
      ]}
      visual={
        <div className="lp-visual-stack">
          <div className="lp-visual-head"><span>Filling now</span><Link href="/dashboard">See all →</Link></div>
          <SquadCards squads={squads} testnet={testnet} />
        </div>
      }
    />
  );
}

export function Stocks({ stocks, listed }: { stocks: LStock[]; listed: number }) {
  if (!stocks.length) return null;
  return (
    <Panel
      id="stocks"
      tone="cream"
      no="02"
      name="Stocks"
      title={<>Real stocks.<br />Real prices.</>}
      lead={`${listed.toLocaleString('en-US')} tokenized US stocks on Base, priced from Coinbase and Chainlink feeds. Buy on your own or start a squad from any of them.`}
      bullets={[
        ['Priced from the feed', 'Every price on this page comes from the same feeds the app reads. Nothing is typed in.'],
        ['Fractions are fine', 'A $10 seat buys $10 of the stock. No whole-share minimum.'],
        ['Sell when you like', 'Your shares sit in your wallet. Sell back to USDC from the app.'],
      ]}
      visual={
        <div className="lp-cards lp-cards-2">
          {stocks.slice(0, 4).map((s) => {
            const c = s.price!.change24hPct!;
            const color = c >= 0 ? 'var(--up)' : 'var(--down)';
            return (
              <Link key={s.address} href={`/stocks/${s.address}`} className="lp-stock">
                <div className="lp-stock-top">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {s.icon ? <img className="lp-logo" src={s.icon} alt="" /> : <span className="lp-logo">{tickerOf(s.symbol)[0]}</span>}
                  <div><b>{tickerOf(s.symbol)}</b><small>{s.name}</small></div>
                </div>
                <svg className="lp-spark-lg" viewBox="0 0 80 26" preserveAspectRatio="none"><path d={spark(s.price!.spark)} stroke={color} /></svg>
                <div className="lp-stock-foot"><b>{money(Number(s.price!.value))}</b><em style={{ color }}>{c >= 0 ? '+' : ''}{c.toFixed(2)}%</em></div>
              </Link>
            );
          })}
        </div>
      }
      below={<TileBand stocks={stocks} />}
    />
  );
}

export function How() {
  const steps: [string, string][] = [
    ['Pick a stock', 'Real US stocks, tokenized on Base and priced from live feeds.'],
    ['Start a squad', 'Choose the seats and the deadline. Share one link.'],
    ['Everyone buys in', 'Each seat is paid in USDC. The squad fills, the purchase happens once.'],
    ['Shares in your wallet', 'Yours alone, behind a passkey. If the squad does not fill, every seat is refunded.'],
  ];
  return (
    <Panel
      id="how"
      tone="dark"
      no="03"
      name="How it works"
      title={<>From one link<br />to shares in your wallet.</>}
      lead="Four steps. No brokerage account, no seed phrase, no waiting for everyone to send you money first."
      visual={
        <ol className="lp-steps">
          {steps.map(([t, b], i) => (
            <li key={t}><i>{String(i + 1).padStart(2, '0')}</i><b>{t}</b><span>{b}</span></li>
          ))}
        </ol>
      }
    />
  );
}

export function Security({ chainId, squad, stocks, squads }: { chainId: number; squad: string | null; stocks: LStock[]; squads: LSquad[] }) {
  return (
    <Panel
      id="security"
      tone="violet"
      no="04"
      name="Identity"
      title={<>Your face is the key.<br />The chain is the record.</>}
      lead="One passkey makes the wallet that holds your USDC and signs your buys. It never leaves your phone, and Stokd never sees it."
      bullets={[
        ['No seed phrase', 'Nothing to write down, photograph, or lose. Face ID or Touch ID is the sign-in.'],
        ['Only you can sign', 'Every buy, sell and squad seat is signed on your device. The server can’t move your money.'],
        ['Proof on-chain', squad ? 'Squads are a public contract on Base. Seats, fills and refunds can be checked by anyone.' : 'Squads are a public contract on Base.'],
      ]}
      visual={
        <div className="lp-visual-stack center">
          <Phone step={3} stocks={stocks} squads={squads} />
          {squad && <a className="lp-more" href={`${explorer(chainId)}/address/${squad}`} target="_blank" rel="noreferrer">Squad contract on BaseScan →</a>}
        </div>
      }
      flip
    />
  );
}

export function Rails({ tradable }: { tradable: number }) {
  const rails: [string, string][] = [
    ['Base', 'Every squad, trade and refund settles on Base.'],
    ['Tokenized stocks', `Coinbase’s tokenized US stocks. ${tradable} have a live USDC pool on Base today.`],
    ['Chainlink', 'Price feeds for every stock, read on-chain.'],
    ['USDC', 'Seats are paid in USDC, so a $10 seat is $10.'],
    ['Passkeys', 'A passkey wallet instead of a seed phrase.'],
  ];
  return (
    <Panel
      id="rails"
      tone="cream"
      no="05"
      name="Built on"
      title={<>Built on rails<br />that already work.</>}
      lead="Stokd adds the squad. Everything else is infrastructure that is live on Base today."
      visual={
        <div className="lp-rails">
          {rails.map(([t, b]) => <div key={t} className="lp-rail"><b>{t}</b><span>{b}</span></div>)}
          <small className="lp-note">Stokd is not affiliated with, or endorsed by, Base, Coinbase, Chainlink, Circle or any listed company.</small>
        </div>
      }
    />
  );
}

export function Invite({ squad }: { squad: LSquad | null }) {
  const t = squad ? tickerOf(squad.stock.symbol) : 'NVDA';
  return (
    <Panel
      id="invite"
      tone="dark"
      no="06"
      name="Invite"
      title={<>Send one link.<br />That’s the whole pitch.</>}
      lead="Every squad has a page at stokdapp.xyz. Your friends open it, see the seats and the deadline, and join from there. No app needed to look."
      visual={
        <div className="lp-invite-card">
          <div className="lp-url"><span>stokdapp.xyz/s/{squad?.id ?? '…'}</span></div>
          <div className="lp-kicker"><i />SQUAD INVITE</div>
          <b className="lp-invite-title">{t} squad</b>
          {squad ? (
            <>
              <p>{squad.stock.name ?? t}. {dollarsFromUnits(squad.seatPrice)} a seat, {squad.seatsTaken} of {squad.seats} filled.</p>
              <div className="lp-bar big"><i style={{ width: `${Math.max(4, (squad.seatsTaken / squad.seats) * 100)}%` }} /></div>
              <div className="lp-meta"><span>{left(squad.deadline)}</span><span>{squad.seatsLeft} seat{squad.seatsLeft === 1 ? '' : 's'} left</span></div>
              <Link href={`/s/${squad.id}`} className="lp-btn solid">Open this squad</Link>
            </>
          ) : (
            <>
              <p>This is what your friends see. Seats, price and deadline, read from the chain.</p>
              <div className="lp-bar big"><i style={{ width: '4%' }} /></div>
              <div className="lp-meta"><span>No open squads yet</span><span>Start one</span></div>
              <Link href="/dashboard" className="lp-btn solid">Start a squad</Link>
            </>
          )}
        </div>
      }
      flip
    />
  );
}

export function Closing() {
  return (
    <section className="lp-panel gold lp-close">
      <h2><span>Own stocks.</span><span>With your people.</span></h2>
      <div className="lp-cta">
        <Link href="/dashboard" className="lp-btn solid">Open web app</Link>
        <span className="lp-btn ghost">iOS app: coming soon</span>
      </div>
      <i className="lp-mark" aria-hidden="true" />
    </section>
  );
}

export function Footer({ chainId, squad }: { chainId: number; squad: string | null }) {
  return (
    <footer className="lp-foot">
      <div className="lp-foot-grid">
        <div className="lp-foot-brand">
          <span className="lp-brand"><i />Stokd</span>
          <span>Own stocks with your people. Built on Base.</span>
        </div>
        <div>
          <b>Product</b>
          <Link href="/dashboard">Web app</Link>
          <a href="#squads">Squads</a>
          <a href="#stocks">Stocks</a>
          <a href="#how">How it works</a>
        </div>
        <div>
          <b>On-chain</b>
          <a href="https://base.org" target="_blank" rel="noreferrer">Base</a>
          {squad && <a href={`${explorer(chainId)}/address/${squad}`} target="_blank" rel="noreferrer">Squad contract</a>}
          <a href="https://www.coinbase.com/tokenized-stocks" target="_blank" rel="noreferrer">Tokenized stocks</a>
        </div>
      </div>
      <small>
        © {new Date().getFullYear()} Stokd. Tokenized stocks track a company’s price. They give no ownership or voting rights in the company.
        Stokd is not affiliated with, or endorsed by, Base, Coinbase, or any listed company. Nothing here is investment advice.
      </small>
    </footer>
  );
}
