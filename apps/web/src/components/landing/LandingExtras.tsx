'use client';

import './landing-extras.css';
import { logoSrc } from '@/lib/logo';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';

import { Mark } from '@/components/Mark';
import { money, tickerOf, type LandingData, type LStock } from '@/lib/landing';
import { Wordmark } from './AgentsLanding';

const Arrow = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

/** Adds `.in` once the element scrolls into view, for the reveal animations. */
function useReveal<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [inView, setIn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => e?.isIntersecting && setIn(true), { threshold: 0.2 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return [ref, inView] as const;
}

function Logo({ s, size = 28 }: { s: LStock; size?: number }) {
  const t = tickerOf(s.symbol);
  return s.icon ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img className="lx-logo" src={logoSrc(s.icon)} alt="" style={{ width: size, height: size }} />
  ) : (
    <span className="lx-logo lx-logo-letter" style={{ width: size, height: size }}>{t[0]}</span>
  );
}

// ---------------------------------------------------------------- built on

/**
 * The rails Stokd runs on, named in plain text. No third-party logos: the hackathon rules allow naming
 * Base and partners only to state accurately what the product uses.
 */
const RAILS: { name: string; note: string; glyph: string; color: string }[] = [
  { name: 'Base', note: 'Every buy, squad and refund settles here', glyph: '◼', color: '#0052FF' },
  { name: 'Tokenized stocks', note: 'US stocks as tokens on Base', glyph: '◆', color: '#12A150' },
  { name: 'Chainlink', note: 'Price feeds, read on-chain', glyph: '⬡', color: '#375BD2' },
  { name: 'USDC', note: 'Seats and trades are paid in dollars', glyph: '$', color: '#2775CA' },
  { name: 'Blockscout', note: 'Deposits and withdrawals on the Activity page', glyph: '◇', color: '#5353D3' },
  { name: 'Alchemy', note: 'First backup when the explorer is down', glyph: '△', color: '#363FF9' },
  { name: 'Moralis', note: 'Second backup for on-chain history', glyph: '○', color: '#1C6BF0' },
  { name: 'Passkeys', note: 'Sign in with Face ID or Touch ID', glyph: '◉', color: '#8B5CF6' },
  { name: 'Claude', note: 'The model behind Ask Stokd', glyph: '✳', color: '#D97757' },
  { name: 'ChatGPT', note: 'Connect it to trade within your limits', glyph: '✦', color: '#10A37F' },
  { name: 'Grok', note: 'Connect it to trade within your limits', glyph: '✕', color: '#8A8A8A' },
];

export function BuiltOn() {
  const row = RAILS.map((r) => (
    <span key={r.name} className="lx-rail" title={r.note} style={{ '--c': r.color } as React.CSSProperties}>
      <i aria-hidden>{r.glyph}</i>
      {r.name}
    </span>
  ));
  return (
    <section className="lx-built" aria-label="Built on">
      <p>Built on</p>
      <div className="lx-built-track">
        <div className="lx-built-in">{row}{row}</div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- three-up features

function SeatsVisual() {
  return (
    <div className="lx-vis lx-vis-seats" aria-hidden>
      {Array.from({ length: 5 }, (_, i) => <i key={i} style={{ animationDelay: `${i * 0.45}s` }} />)}
      <span>Fills, then buys once</span>
    </div>
  );
}

function AgentVisual() {
  return (
    <div className="lx-vis lx-vis-agent" aria-hidden>
      <div className="lx-bub me">Start an NVDA squad for 5</div>
      <div className="lx-bub ai"><i /><i /><i /></div>
    </div>
  );
}

function LimitVisual() {
  return (
    <div className="lx-vis lx-vis-limit" aria-hidden>
      <div className="lx-gauge"><i /></div>
      <div className="lx-gauge-row"><span>Spent this week</span><b>Inside your limit</b></div>
    </div>
  );
}

export function Features() {
  const [ref, inView] = useReveal<HTMLElement>();
  const cards = [
    { no: '01', name: 'Buy', title: 'Solo or together.', body: 'Buy on your own in one tap, or share a link and split one purchase. Shares land in each person’s own wallet.', vis: <SeatsVisual /> },
    { no: '02', name: 'Agent', title: 'An agent in your chat.', body: 'Ask Claude or ChatGPT to find a stock, start a squad and fill it.', vis: <AgentVisual /> },
    { no: '03', name: 'Limits', title: 'Rules you sign once.', body: 'A weekly cap and a per-trade cap. Anything outside them waits for your tap.', vis: <LimitVisual /> },
  ];
  return (
    <section ref={ref} className={`lx-features ${inView ? 'in' : ''}`} id="features">
      <div className="lx-head">
        <h2>Buy alone or <em>together.</em></h2>
        <p>Buy on your own, start a squad, or ask an agent. With limits you set, on Base.</p>
      </div>
      <div className="lx-cards">
        {cards.map((c, i) => (
          <article key={c.no} className="lx-card" style={{ transitionDelay: `${i * 0.08}s` }}>
            {c.vis}
            <small>{c.no} / {c.name.toUpperCase()}</small>
            <h3>{c.title}</h3>
            <p>{c.body}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- the app

const SCREENS = [
  {
    src: '/landing/app/home.webp',
    eyebrow: 'Home',
    title: 'Your money, ready when you open it.',
    body: 'Your balance is already there. Add money, ask Stokd for a mix, and see what’s moving today.',
    alt: 'Stokd Home: your balance, Add money and Receive, Ask Stokd for a mix, and the hot stocks',
  },
  {
    src: '/landing/app/stocks.webp',
    eyebrow: 'Stocks',
    title: 'Every tokenized stock, in one list.',
    body: 'Search hundreds of real stocks with live prices. Filter to the ones you can buy right now.',
    alt: 'Stokd Stocks: every tokenized stock with live prices, search and filters',
  },
  {
    src: '/landing/app/stock.webp',
    eyebrow: 'Buy',
    title: 'A live chart, then one tap.',
    body: 'Prices straight from the pool on Base, checked against Chainlink. Face ID approves the buy.',
    alt: 'Stokd stock page: a live candle chart and a Buy button',
  },
  {
    src: '/landing/app/squad.webp',
    eyebrow: 'Squads',
    title: 'Fill a squad with friends.',
    body: 'Share a link, everyone takes a seat, and the shares land in each person’s own wallet.',
    alt: 'Stokd squad: friends filling seats to buy one stock together',
  },
];

const ROTATE_MS = 7000;

/**
 * The iPhone app as it really looks, one screen at a time: words on the left, the phone on the right, and
 * numbered steps that move on by themselves (and on click). Stops rotating while hovered, off screen, or
 * when the visitor prefers less motion.
 */
export function AppScreens() {
  const [ref, inView] = useReveal<HTMLElement>();
  const [at, setAt] = useState(0);
  const [hold, setHold] = useState(false);
  const [still, setStill] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setStill(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    if (!inView || hold || still) return;
    const id = window.setInterval(() => {
      if (!document.hidden) setAt((i) => (i + 1) % SCREENS.length);
    }, ROTATE_MS);
    return () => window.clearInterval(id);
  }, [inView, hold, still, tick]);

  const pick = (i: number) => {
    setAt(i);
    setTick((n) => n + 1); // restart the timer so a click gets the full seven seconds
  };

  const s = SCREENS[at]!;
  return (
    <section ref={ref} className={`lx-app ${inView ? 'in' : ''}`} id="app" onMouseEnter={() => setHold(true)} onMouseLeave={() => setHold(false)}>
      <div className="lx-app-grid">
        <div className="lx-app-copy">
          <div key={at} className="lx-app-slide" aria-live="polite">
            <small className="lx-eyebrow">{s.eyebrow}</small>
            <h2>{s.title}</h2>
            <p>{s.body}</p>
          </div>
          <ol className="lx-app-rail" role="tablist" aria-label="Stokd on iPhone">
            {SCREENS.map((sc, i) => (
              <li key={sc.src}>
                {i > 0 && <span className="lx-app-line" aria-hidden />}
                <button
                  type="button"
                  role="tab"
                  aria-selected={i === at}
                  aria-label={sc.eyebrow}
                  className={`lx-app-num ${i === at ? 'on' : ''}`}
                  onClick={() => pick(i)}
                >
                  {String(i + 1).padStart(2, '0')}
                </button>
              </li>
            ))}
          </ol>
        </div>
        <div className="lx-app-stage" aria-hidden>
          {SCREENS.map((sc, i) => (
            <div key={sc.src} className={`lx-phone ${i === at ? 'on' : ''}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={sc.src} alt={sc.alt} width={560} height={1214} loading={i === 0 ? 'eager' : 'lazy'} decoding="async" />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- stock mix

type Line = { s: LStock; pct: number };

/** Splits 100 across weights, whole numbers that always sum to 100. */
function normalise(lines: Line[]): Line[] {
  const total = lines.reduce((a, l) => a + l.pct, 0) || 1;
  let acc = 0;
  return lines.map((l, i) => {
    const pct = i === lines.length - 1 ? 100 - acc : Math.round((l.pct / total) * 100);
    acc += pct;
    return { ...l, pct };
  });
}

/**
 * An interactive stock mix with real stocks at live prices. The chips edit it the way Ask Stokd does;
 * the amounts are an example and nothing is bought here.
 */
export function StockMix({ stocks }: { stocks: LStock[] }) {
  const pool = useMemo(() => stocks.filter((s) => s.price).slice(0, 5), [stocks]);
  const start = useMemo<Line[]>(() => normalise(pool.slice(0, 3).map((s, i) => ({ s, pct: [40, 35, 25][i]! }))), [pool]);
  const [lines, setLines] = useState<Line[]>(start);
  const [budget, setBudget] = useState(100);
  const [note, setNote] = useState<string | null>(null);
  const [ref, inView] = useReveal<HTMLElement>();
  useEffect(() => {
    setLines(start);
  }, [start]);
  if (pool.length < 3) return null;

  const extra = pool.find((s) => !lines.some((l) => l.s.address === s.address));
  const first = lines[0]!;
  const describe = (ls: Line[], b: number) =>
    `Here’s the mix: ${ls.map((l) => `${l.pct}% ${tickerOf(l.s.symbol)}`).join(', ')}, $${b} in all. Change anything before you review each buy.`;

  const chips = [
    { label: 'Make it equal', run: () => setLines((ls) => normalise(ls.map((l) => ({ ...l, pct: 1 })))) },
    extra && lines.length < 5
      ? { label: `Add ${tickerOf(extra.symbol)}`, run: () => setLines((ls) => normalise([...ls.map((l) => ({ ...l, pct: l.pct * 0.8 })), { s: extra, pct: 20 }])) }
      : null,
    { label: budget === 500 ? 'Use $100' : 'Use $500', run: () => setBudget((b) => (b === 500 ? 100 : 500)) },
    lines.length > 2 ? { label: `Less ${tickerOf(first.s.symbol)}`, run: () => setLines((ls) => normalise(ls.map((l, i) => ({ ...l, pct: i === 0 ? Math.max(5, l.pct - 15) : l.pct })))) } : null,
    { label: 'Start over', run: () => { setLines(start); setBudget(100); } },
  ].filter(Boolean) as { label: string; run: () => void }[];

  return (
    <section ref={ref} className={`lx-mix ${inView ? 'in' : ''}`} id="stock-mix">
      <div className="lx-head">
        <h2>Build your <em>stock mix.</em></h2>
        <p>Ask Stokd for a mix, nudge it with a tap, then buy it alone or with your squad.</p>
      </div>
      <div className="lx-mix-stage">
        <div className="lx-mix-win">
          <div className="lx-mix-chat">
            <div className="lx-mix-top"><span><Mark size={16} />Ask Stokd</span><small>Interactive example</small></div>
            <div className="lx-mix-thread">
              <div className="lx-bub me">${budget} across today’s biggest movers</div>
              <div className="lx-bub ai lx-bub-text" key={describe(lines, budget)}>{note ?? describe(lines, budget)}</div>
            </div>
            <div className="lx-mix-chips">
              {chips.map((c) => (
                <button
                  key={c.label}
                  type="button"
                  onClick={() => {
                    setNote(null);
                    c.run();
                  }}
                >
                  {c.label}
                </button>
              ))}
            </div>
            <p className="lx-mix-motto">Stokd proposes. Your wallet approves.</p>
          </div>

          <div className="lx-mix-card">
            <div className="lx-mix-card-top"><b>Stock mix</b><span>{lines.length} stocks</span></div>
            <small>Total</small>
            <div className="lx-mix-total">${budget.toLocaleString('en-US')}.00</div>
            <div className="lx-mix-bar">{lines.map((l, i) => <i key={l.s.address} style={{ flexGrow: l.pct, background: BAR[i % BAR.length] }} />)}</div>
            <ul>
              {lines.map((l, i) => {
                const usd = (budget * l.pct) / 100;
                const px = Number(l.s.price!.value);
                return (
                  <li key={l.s.address}>
                    <Logo s={l.s} size={34} />
                    <div className="lx-mix-name"><b>{l.s.name}</b><small>{tickerOf(l.s.symbol)} · {money(px)}</small></div>
                    <div className="lx-mix-amt"><b>{money(usd)}</b><small><i style={{ background: BAR[i % BAR.length] }} />{l.pct}% · ≈ {(usd / px).toFixed(4)}</small></div>
                  </li>
                );
              })}
            </ul>
            <Link href="/ask" className="lx-btn">Review mix <Arrow /></Link>
          </div>
        </div>
      </div>
      <p className="lx-note">Prices are live. The mix and amounts are an example; no funds move on this page.</p>
    </section>
  );
}

const BAR = ['#6b7a5f', '#c9a96e', '#8b7cff', '#6bb6ff', '#e08a6b'];

// ---------------------------------------------------------------- three steps, with pictures

export function Steps({ stocks }: { stocks: LStock[] }) {
  const [ref, inView] = useReveal<HTMLElement>();
  const top = stocks.filter((s) => s.price).slice(0, 3);
  const lead = top[0];
  const steps = [
    {
      img: '/landing/lilac-peaks.webp',
      alt: 'Painted lilac mountains above a green meadow',
      title: 'Ask for what you want.',
      body: 'Stocks, a squad, a mix. In plain words, in Stokd or in your agent.',
      chip: <div className="lx-chip-logos">{top.map((s) => <Logo key={s.address} s={s} size={30} />)}</div>,
    },
    {
      img: '/landing/lake-lookout.webp',
      alt: 'A painted lake below misty blue mountains',
      title: 'Review the details.',
      body: 'Amount, price, route and fees, laid out before anything moves.',
      chip: lead ? <div className="lx-chip-row"><span>Price</span><b>{money(Number(lead.price!.value))}</b></div> : null,
    },
    {
      img: '/landing/golden-field.webp',
      alt: 'Painted golden hills in warm evening light',
      title: 'You approve.',
      body: 'Face ID signs it on your device. No one else can.',
      chip: <div className="lx-chip-btn">Approve <Arrow /></div>,
    },
  ];
  return (
    <section ref={ref} className={`lx-steps ${inView ? 'in' : ''}`} id="three-steps">
      <div className="lx-head">
        <div className="lx-eyebrow">How a buy works</div>
        <h2>Trade in <em>three steps.</em></h2>
        <p>Stokd helps you get there. You stay in charge of every one.</p>
      </div>
      <div className="lx-step-grid">
        {steps.map((s, i) => (
          <article key={s.title} className="lx-step" style={{ transitionDelay: `${i * 0.1}s` }}>
            <div className="lx-step-pic" style={{ backgroundImage: `url(${s.img})` }} role="img" aria-label={s.alt}>
              <span className="lx-step-no">{String(i + 1).padStart(2, '0')}<small> / 03</small></span>
              {s.chip && <div className="lx-step-chip">{s.chip}</div>}
            </div>
            <div className="lx-step-text">
              <h3>{s.title}</h3>
              <p>{s.body}</p>
            </div>
          </article>
        ))}
      </div>
      <div className="lx-center"><Link href="/ask" className="lx-btn">Try it with Ask Stokd <Arrow /></Link></div>
    </section>
  );
}

// ---------------------------------------------------------------- footer

export function BigFooter({ d }: { d: LandingData }) {
  const explorer = d.chain.id === 8453 ? 'https://basescan.org' : 'https://sepolia.basescan.org';
  return (
    <>
    <footer className="lx-foot">
      <div className="lx-foot-grid">
        <div className="lx-foot-brand">
          <span className="lx-foot-mark"><Mark size={16} />Stokd</span>
          <p>Buy tokenized stocks on your own or with your people, and let your agent do the legwork. Within limits you sign.</p>
        </div>
        <div>
          <h4>Product</h4>
          <a href="#market">Live market</a>
          <a href="#stock-mix">Stock mix</a>
          <a href="#three-steps">How a buy works</a>
          <a href="#faq">Questions</a>
        </div>
        <div>
          <h4>App</h4>
          <Link href="/dashboard">Dashboard</Link>
          <Link href="/ask">Ask Stokd</Link>
          <Link href="/squads">Squads</Link>
          <Link href="/stocks">Stocks</Link>
        </div>
        <div>
          <h4>Resources</h4>
          <Link href="/agents">Connect your agent</Link>
          <Link href="/status">Status</Link>
          {d.chain.squad && <a href={`${explorer}/address/${d.chain.squad}`} target="_blank" rel="noreferrer">Squad contract</a>}
          <a href="https://docs.base.org" target="_blank" rel="noreferrer">Base docs</a>
        </div>
      </div>
      <div className="lx-foot-bottom">
        <span>© {new Date().getFullYear()} Stokd</span>
        <div className="lx-foot-end">
          <span className="lx-built-on">Built on <i aria-hidden />Base</span>
          <a href="#top" className="lx-top" onClick={(e) => { e.preventDefault(); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Back to top <span aria-hidden>↑</span></a>
        </div>
      </div>
      <p className="lx-fine">
        Tokenized stocks track a company’s price. They give no ownership or voting rights. Nothing here is investment advice. Stokd is not
        affiliated with, or endorsed by, Base, Coinbase, Chainlink, Circle, Anthropic or any listed company.
        {d.chain.testnet ? ' Squads are running on a test network while Stokd is in testing.' : ''}
      </p>
    </footer>
    <Wordmark />
    </>
  );
}
