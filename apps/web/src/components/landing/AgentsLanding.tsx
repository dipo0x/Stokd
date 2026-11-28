import Link from 'next/link';

import { dollarsFromUnits, left, type LandingData, tickerOf } from '@/lib/landing';
import { Mark } from '@/components/Mark';
import { GetTheApp } from './GetTheApp';
import { AGENT_APPS, GROK_READY, HEADER_APPS } from './AgentLogos';

const Arrow = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

export function Nav() {
  return (
    <header className="o-nav">
      <Link href="/" className="o-brand"><Mark />Stokd</Link>
      <nav className="o-links" aria-label="Sections">
        <a href="#market">Market</a>
        <a href="#stock-mix">Stock mix</a>
        <a href="#how">How it works</a>
        <a href="#squads">Squads</a>
        <a href="#faq">Questions</a>
      </nav>
      <div className="o-nav-end">
        <span className="o-works">
          {HEADER_APPS.map(({ name, Logo }) => (
            <Link key={name} href="/agents" className={`o-agent o-agent-${name.toLowerCase()}`} title={name} aria-label={`Use Stokd in ${name}`}>
              <Logo size={18} />
            </Link>
          ))}
        </span>
        <Link href="/dashboard" className="o-weblink">Web app</Link>
        <GetTheApp />
      </div>
    </header>
  );
}

export function Hero() {
  return (
    <section className="o-hero">
      <h1>
        Buy stocks on Base.
        <br />
        <span>On your own or with your squad.</span>
      </h1>
      <p>
        Buy a tokenized stock straight from your own wallet, or split one buy with friends in a squad. Ask Claude
        {GROK_READY ? ', ChatGPT or Grok' : ' or ChatGPT'} to help find it. All inside limits you sign.
      </p>
      <div className="o-ctas">
        <Link href="/agents" className="o-btn">Connect your agent <Arrow /></Link>
        <a href="#how" className="o-link">See how it works</a>
      </div>
    </section>
  );
}

/** An illustrative exchange, labelled as one. The numbers in it are an example, not a live squad. */
export function Demo() {
  return (
    <section className="o-demo-wrap">
      <div className="o-demo">
        <div className="o-chat">
          <div className="o-chat-top">
            <span className="o-mini"><Mark size={14} />Stokd</span>
            <span className="o-dim">Example conversation</span>
          </div>
          <div className="o-msgs">
            <div className="o-you">Start an NVDA squad for me and the group chat. 4 seats, $10 each.</div>
            <div className="o-bot">
              <div>Squad started and your seat is taken.</div>
              <div className="o-bot-meta">
                <span>NVDA · 1 of 4 seats</span>
                <span>$15 left today</span>
              </div>
            </div>
            <div className="o-you">Put $40 into Tesla too.</div>
            <div className="o-bot">That’s above your $25 per-buy limit. It’s waiting for you to approve in Stokd.</div>
          </div>
          <div className="o-chat-foot"><i />Your friends. Your limits. Your call.</div>
        </div>
      </div>
      <div className="o-apps">
        <div className="eyebrow">Works in the apps you already use</div>
        <div className="o-app-row">
          {AGENT_APPS.map(({ name, Logo }) => (
            <span key={name} title={name} aria-label={name}><Logo size={30} /></span>
          ))}
        </div>
      </div>
    </section>
  );
}

export function Together({ d }: { d: LandingData }) {
  const squads = d.squads.slice(0, 3);
  const movers = d.hot.slice(0, 3);
  return (
    <section className="o-band" id="squads">
      <div className="o-split">
        <div>
          <div className="eyebrow">Better together</div>
          <h2>
            Your AI finds the stock.
            <br />
            Your friends fill the squad.
          </h2>
          <p>
            A squad is one buy split between friends: a stock, a number of seats and a seat price. When every seat is taken, Stokd buys
            once and sends each person their share. If it doesn’t fill in time, everyone gets their money back.
          </p>
          <p>Your agent can start squads, find ones that are close to full and take a seat for you, all from the chat you already have open.</p>
          <p>Squads are optional. Every stock you can buy on Base also has its own Buy button, for buying on your own.</p>
          <Link href="/squads" className="o-link">See open squads <Arrow /></Link>
        </div>
        <div className="o-panel">
          {squads.length > 0 ? (
            <>
              <div className="o-panel-head"><span className="eyebrow">Open right now</span><span className="o-live"><i />Live</span></div>
              {squads.map((s) => (
                <Link key={s.id} href={`/squads/${s.code ?? s.id}`} className="o-squad">
                  <div className="o-sq-top">
                    <b>{tickerOf(s.stock.symbol)} squad</b>
                    <span>{dollarsFromUnits(s.seatPrice)} a seat</span>
                  </div>
                  <div className="o-seats">
                    {Array.from({ length: s.seats }, (_, i) => (
                      <i key={i} className={i < s.seatsTaken ? 'on' : ''} />
                    ))}
                  </div>
                  <div className="o-sq-foot">
                    <span>{s.seatsLeft} of {s.seats} seats left</span>
                    <span>{left(s.deadline)}</span>
                  </div>
                </Link>
              ))}
            </>
          ) : (
            <>
              <div className="o-panel-head"><span className="eyebrow">Moving today</span><span className="o-live"><i />Live</span></div>
              {movers.map((s) => {
                const pct = s.price?.change24hPct ?? 0;
                return (
                  <Link key={s.address} href={`/stocks/${s.address}`} className="o-squad">
                    <div className="o-sq-top">
                      <b>{tickerOf(s.symbol)}</b>
                      <span className={pct >= 0 ? 'up' : 'down'}>{pct >= 0 ? '+' : '−'}{Math.abs(pct).toFixed(2)}%</span>
                    </div>
                    <div className="o-sq-foot">
                      <span>{s.name}</span>
                      <span>${Number(s.price?.value ?? 0).toFixed(2)}</span>
                    </div>
                  </Link>
                );
              })}
              {movers.length === 0 && <div className="o-dim" style={{ padding: 18 }}>Prices will show here once the market feed is back.</div>}
            </>
          )}
        </div>
      </div>
    </section>
  );
}

const STEPS = [
  { t: 'Sign in to Stokd', d: 'Use your passkey and confirm your email. Your wallet is yours; Stokd never holds your keys.', cta: { label: 'Sign in', href: '/dashboard' } },
  { t: 'Add USDC', d: 'Your agent can only use what’s in your wallet. Nothing else is ever touched.' },
  { t: 'Set your limits', d: 'Pick a per-buy amount and a daily amount, and sign them with your wallet. The daily cap is enforced on chain.', cta: { label: 'Agent limits', href: '/agents' } },
  { t: 'Add Stokd to your app', d: `Paste one address into Claude${GROK_READY ? ', ChatGPT or Grok' : ' or ChatGPT'} and approve it. About a minute.`, cta: { label: 'Setup steps', href: '/agents' } },
  { t: 'Ask it to start or join a squad', d: 'Inside your limits it acts. Above them, it asks you first.' },
];

export function How() {
  return (
    <section className="o-band2" id="how">
      <div className="o-split o-split-steps">
        <div className="o-sticky">
          <div className="eyebrow">How it works</div>
          <h2>
            Five steps.
            <br />
            Then just ask.
          </h2>
          <p>Set it up once on Stokd, decide what your agent may spend, then bring it into the app you already talk to.</p>
          <Link href="/agents" className="o-btn">Get connected <Arrow /></Link>
        </div>
        <ol className="o-steps">
          {STEPS.map((s, i) => (
            <li key={s.t}>
              <span className="o-num">{String(i + 1).padStart(2, '0')}</span>
              <div>
                <b>{s.t}</b>
                <p>{s.d}</p>
                {s.cta && <Link href={s.cta.href} className="o-mini-link">{s.cta.label} <Arrow /></Link>}
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

export function Prompts({ d }: { d: LandingData }) {
  const top = d.hot[0] ? tickerOf(d.hot[0].symbol) : 'NVDA';
  const cards = [
    { k: 'Research', q: `“Why is ${top} moving today?”`, d: 'Prices, the day’s move and what’s behind it, in plain words.' },
    { k: 'Squads', q: '“Find me a squad that’s nearly full.”', d: 'Open squads, seats left and time left, and a seat taken for you if you say so.' },
    { k: 'Portfolio', q: '“How did my squads do this week?”', d: 'What you hold through filled squads, what you put in and where it stands.' },
  ];
  return (
    <section className="o-section">
      <div className="o-center">
        <div className="eyebrow">A place to start</div>
        <h2>
          Fewer tabs.
          <br />
          More done together.
        </h2>
        <p>A question, a squad, a check-in. Start wherever you are.</p>
      </div>
      <div className="o-cards">
        {cards.map((c) => (
          <div key={c.k} className="o-card">
            <div className="eyebrow">{c.k}</div>
            <h3>{c.q}</h3>
            <p>{c.d}</p>
            <Link href="/agents" className="o-mini-link">Connect to try it <Arrow /></Link>
          </div>
        ))}
      </div>
    </section>
  );
}

const RULES = [
  { t: 'A cap you sign', d: 'Your daily amount is a spend permission signed by your wallet. Base enforces it, not a setting on our server.' },
  { t: 'A per-buy ceiling', d: 'Each buy or seat stays under the amount you chose. Bigger asks wait for you.' },
  { t: 'Your money, your wallet', d: 'Stock and refunds go to your wallet. Stokd never holds either.' },
  { t: 'Gone in one click', d: 'Remove an app or take back your limits from the Agents page at any time.' },
];

export function Limits() {
  return (
    <section className="o-band" id="limits">
      <div className="o-center">
        <div className="eyebrow">The limits are yours</div>
        <h2>
          More help.
          <br />
          The same control.
        </h2>
        <p>You decide what’s allowed. Stokd checks before your agent acts.</p>
      </div>
      <div className="o-rules">
        {RULES.map((r, i) => (
          <div key={r.t}>
            <span className="o-num">{String(i + 1).padStart(2, '0')}</span>
            <b>{r.t}</b>
            <p>{r.d}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

const FAQ = [
  { q: 'Do I need a squad to buy?', a: 'No. Every stock you can buy on Base has a Buy button on its page that buys from your own wallet. A squad is optional, for splitting one buy with friends.' },
  { q: 'Does my agent get my keys or my passkey?', a: 'No. Your app gets a sign-in token for Stokd, nothing else. Money only moves through the spend permission you signed, and only up to its cap.' },
  { q: 'What can it do without limits?', a: 'Research stocks, read squads and look at your portfolio. To start or join a squad or buy, you set limits first.' },
  { q: 'What happens above my limit?', a: 'Nothing moves. The request waits on Stokd for you to approve or decline.' },
  { q: 'What if a squad doesn’t fill?', a: 'Everyone, including you, gets their USDC back after the deadline. Your agent can’t change that.' },
  { q: 'Do tokenized stocks make me a shareholder?', a: 'No. They track the company’s price but give no ownership or voting rights. Nothing on Stokd is investment advice.' },
  { q: 'How do I disconnect?', a: 'Open Agents on Stokd and remove the app, or take back your limits. It stops at once.' },
];

export function Faq() {
  return (
    <section className="o-section" id="faq">
      <div className="o-split o-split-steps">
        <div>
          <div className="eyebrow">Before you begin</div>
          <h2>Good questions.</h2>
        </div>
        <div className="o-faq">
          {FAQ.map((f) => (
            <details key={f.q}>
              <summary>{f.q}</summary>
              <p>{f.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

export function Closing() {
  return (
    <section className="o-closing">
      <h2>
        Bring your agent.
        <br />
        <span>Bring your friends.</span>
      </h2>
      <Link href="/agents" className="o-btn">Connect your agent <Arrow /></Link>
    </section>
  );
}

/** Where Stokd lives elsewhere. Empty until the accounts exist; icons appear as soon as a link is added. */
const SOCIALS: { label: string; href: string; d: string }[] = [];

/** Echo layers of the giant wordmark: faint at the back, sage at the front. Each layer is one solid colour. */
const ECHO = ['#ece9e0', '#e4e1d6', '#dbd8cc', '#d1cfc1', '#c3c6b4', '#b0b8a2', '#9aa78c', '#839276', '#6b7a5f'];

export function Footer({ d }: { d: LandingData }) {
  return (
    <footer className="o-foot">
      <div className="o-foot-rule" />
      <div className="o-foot-row">
        <nav>
          <Link href="/stocks">Stocks</Link>
          <Link href="/squads">Squads</Link>
          <Link href="/agents">Agents</Link>
          <a href="#faq">Questions</a>
        </nav>
        {SOCIALS.length > 0 && (
          <div className="o-socials">
            {SOCIALS.map((s) => (
              <a key={s.label} href={s.href} aria-label={s.label} target="_blank" rel="noreferrer">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d={s.d} /></svg>
              </a>
            ))}
          </div>
        )}
      </div>
      <p className="o-copy">© {new Date().getFullYear()} Stokd. All rights reserved.</p>
      <p>
        Tokenized stocks track a company’s price. They give no ownership or voting rights. Nothing here is investment advice.
        {d.chain.testnet ? ' Squads are running on a test network while Stokd is in testing.' : ''}
      </p>
      <Wordmark />
    </footer>
  );
}

/** The oversized STOKD across the bottom of the page, drawn as stacked outlines and cut off by the page edge. */
export function Wordmark() {
  return (
    <div className="o-mark" aria-hidden>
      <svg viewBox="0 0 1200 250" preserveAspectRatio="xMidYMax meet">
        {ECHO.map((stroke, i) => {
          const k = ECHO.length - 1 - i;
          return (
            <text
              key={stroke}
              x={600 - k * 3.5}
              y={318 - k * 6.5}
              textAnchor="middle"
              textLength={1150}
              lengthAdjust="spacingAndGlyphs"
              fill="none"
              stroke={stroke}
              strokeWidth={1.4}
              className="o-mark-text"
            >
              STOKD
            </text>
          );
        })}
      </svg>
    </div>
  );
}
