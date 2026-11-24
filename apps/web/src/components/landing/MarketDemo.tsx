'use client';

import './market-demo.css';
import { logoSrc } from '@/lib/logo';

import { useEffect, useMemo, useRef, useState } from 'react';

import { Mark } from '@/components/Mark';
import { money, tickerOf, type LStock } from '@/lib/landing';

const EXAMPLE_USD = 100;
const STEP_MS = 7800;

type Phase = 'enter' | 'cursor' | 'press' | 'approved';

/** Counts from 0 to `to` once per `key`, easing out. */
function useCountUp(to: number, key: string | number, ms = 900, on = true) {
  const [v, setV] = useState(on ? 0 : to);
  useEffect(() => {
    if (!on) {
      setV(to);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const tick = (t: number) => {
      // A frame time can land just before `start`; never let the progress go below zero (a negative price).
      const k = Math.min(1, Math.max(0, (t - start) / ms));
      setV(to * (1 - Math.pow(1 - k, 3)));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to, key, ms, on]);
  return v;
}

function stats(spark: number[]) {
  const first = spark[0]!;
  const last = spark[spark.length - 1]!;
  const lo = Math.min(...spark);
  const hi = Math.max(...spark);
  const week = ((last - first) / first) * 100;
  return { lo, hi, week, trend: week > 1 ? 'Rising' : week < -1 ? 'Falling' : 'Flat' };
}

function geometry(spark: number[], w = 600, h = 200, pad = 14) {
  const lo = Math.min(...spark);
  const hi = Math.max(...spark);
  const span = hi - lo || 1;
  const pts = spark.map((v, i) => [(i / (spark.length - 1)) * w, pad + (1 - (v - lo) / span) * (h - pad * 2)] as const);
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const ticks = [0, 1, 2, 3].map((i) => hi - (span * i) / 3);
  return { line, area: `${line} L${w} ${h} L0 ${h} Z`, end: pts[pts.length - 1]!, ticks };
}

/**
 * The product, live: a framed Stokd window over a painted landscape. Real prices and the real 7-day
 * Chainlink chart for today's biggest movers on Base, cycling on its own; the trade review shows an
 * example $100 buy at the live price and plays the approve step. Nothing is sent.
 */
export function MarketDemo({ stocks, hero = false }: { stocks: LStock[]; hero?: boolean }) {
  // NVIDIA always leads, then today's biggest movers.
  const list = useMemo(() => {
    const ok = stocks.filter((s) => s.price?.spark && s.price.spark.length > 2);
    const pinned = ok.filter((s) => tickerOf(s.symbol) === 'NVDA');
    return [...pinned, ...ok.filter((s) => !pinned.includes(s))].slice(0, 5);
  }, [stocks]);
  const [i, setI] = useState(0);
  const [phase, setPhase] = useState<Phase>('enter');
  const [seen, setSeen] = useState(false);
  const [held, setHeld] = useState(false);
  const [still, setStill] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setStill(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => e && setSeen(e.isIntersecting), { threshold: 0.25 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // The loop: enter, glide to Approve, press, approved, next stock. Paused off screen or when someone picks a stock.
  useEffect(() => {
    if (!seen || still || list.length === 0) return;
    setPhase('enter');
    const t = [
      setTimeout(() => setPhase('cursor'), 2600),
      setTimeout(() => setPhase('press'), 3700),
      setTimeout(() => setPhase('approved'), 4100),
      held ? 0 : setTimeout(() => setI((n) => (n + 1) % list.length), STEP_MS),
    ];
    return () => t.forEach((x) => x && clearTimeout(x));
  }, [i, seen, still, held, list.length]);

  const s = list[i];
  const price = s ? Number(s.price!.value) : 0;
  const shown = useCountUp(price, `${i}-${seen}`, 900, seen && !still);
  if (!s) return null;

  const spark = s.price!.spark!;
  const g = geometry(spark);
  const st = stats(spark);
  const day = s.price!.change24hPct;
  const t = tickerOf(s.symbol);
  const up = st.week >= 0;
  const receive = EXAMPLE_USD / price;

  const logo = (size: number) =>
    s.icon ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img className="md-logo" src={logoSrc(s.icon)} alt="" width={size} height={size} style={{ width: size, height: size }} />
    ) : (
      <span className="md-logo md-logo-letter" style={{ width: size, height: size }}>{t[0]}</span>
    );

  return (
    <section className={`md ${hero ? 'md-hero' : ''}`} id="market">
      {!hero && <div className="md-copy">
        <div className="md-eyebrow"><i />Live market</div>
        <h2>
          Pick a stock. <em>Read the week.</em>
          <br />
          Approve with your passkey.
        </h2>
        <p>The same screen your agent opens for you: live prices from Chainlink on Base, the real seven-day chart, and every trade laid out before it moves.</p>
      </div>}

      <div ref={ref} className={`md-stage ${seen ? 'in' : ''}`}>
        <div className="md-frame">
          <div className="md-window">
            <header className="md-bar">
              <span className="md-brand"><Mark size={18} />Stokd</span>
              <nav className="md-tabs" aria-hidden>
                <span>Dashboard</span>
                <span className="on">Market</span>
                <span>Portfolio</span>
              </nav>
              <span className="md-live"><i />Live on Base</span>
            </header>

            <div className="md-body" key={i}>
              <div className="md-main">
                <div className="md-stock">
                  {logo(44)}
                  <div>
                    <b>{s.name}</b>
                    <small>{t} · Tokenized stock</small>
                  </div>
                  <span className="md-chip">Chainlink price</span>
                </div>

                <div className="md-price">{money(shown)}</div>
                <div className={`md-day ${day == null ? '' : day >= 0 ? 'up' : 'down'}`}>
                  {day == null ? 'No change yet today' : <>{day >= 0 ? '+' : ''}{day.toFixed(2)}% <span>today</span></>}
                </div>

                <div className="md-chart">
                  <svg viewBox="0 0 600 200" preserveAspectRatio="none" aria-label={`${t} over the last seven days`}>
                    <defs>
                      <linearGradient id={`md-fill-${i}`} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0" stopColor={up ? 'var(--md-up)' : 'var(--md-down)'} stopOpacity=".16" />
                        <stop offset="1" stopColor={up ? 'var(--md-up)' : 'var(--md-down)'} stopOpacity="0" />
                      </linearGradient>
                    </defs>
                    {[0, 1, 2, 3].map((k) => <line key={k} x1="0" x2="600" y1={14 + (k * 172) / 3} y2={14 + (k * 172) / 3} className="md-grid" />)}
                    <path d={g.area} fill={`url(#md-fill-${i})`} className="md-area" />
                    <path d={g.line} pathLength={1} className="md-line" style={{ stroke: up ? 'var(--md-up)' : 'var(--md-down)' }} vectorEffect="non-scaling-stroke" />
                  </svg>
                  <span className="md-dot" style={{ left: '100%', top: `${(g.end[1] / 200) * 100}%`, background: up ? 'var(--md-up)' : 'var(--md-down)' }} />
                  <div className="md-yaxis">{g.ticks.map((v, k) => <span key={k}>{money(v)}</span>)}</div>
                </div>
                <div className="md-xaxis"><span>7 days ago</span><span>Today</span></div>

                <div className="md-range">
                  <span className="on">7D</span>
                  <small>Chainlink NAV on Base</small>
                </div>

                <div className="md-week">
                  <div className="md-week-head">
                    <b>This week</b>
                    <span className={`md-pill ${up ? 'up' : 'down'}`}>{st.trend}</span>
                  </div>
                  <div className="md-stats">
                    <div><small>7D change</small><b className={up ? 'up' : 'down'}>{up ? '+' : ''}{st.week.toFixed(2)}%</b></div>
                    <div><small>7D low</small><b>{money(st.lo)}</b></div>
                    <div><small>7D high</small><b>{money(st.hi)}</b></div>
                  </div>
                </div>
              </div>

              <aside className="md-side">
                <div className="md-side-head">
                  <span className="md-spark" aria-hidden>
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M12 2l1.9 6.1L20 10l-6.1 1.9L12 18l-1.9-6.1L4 10l6.1-1.9z" /></svg>
                  </span>
                  <b>Trade review</b>
                  <small>Example</small>
                </div>
                <div className="md-side-body">
                  <div className="md-buy">{logo(26)}<span>Buy {s.name}</span></div>
                  <div className="md-amount">${EXAMPLE_USD}<small>USDC</small></div>
                  <dl className="md-rows">
                    <div><dt>You receive</dt><dd>≈ {receive.toFixed(4)} {t}</dd></div>
                    <div><dt>Price</dt><dd>{money(price)}</dd></div>
                    <div><dt>Network</dt><dd>Base</dd></div>
                    <div><dt>Fees</dt><dd>Quoted when you approve</dd></div>
                  </dl>
                  <div className="md-check">
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6L9 17l-5-5" /></svg>
                    You approve every trade with your passkey.
                  </div>
                  <div className={`md-approve ${phase}`}>
                    <span className="md-approve-label">{phase === 'approved' ? 'Approved' : 'Approve trade'}</span>
                    <span className="md-approve-icon">
                      {phase === 'approved' ? (
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6L9 17l-5-5" /></svg>
                      ) : (
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                      )}
                    </span>
                    <span className={`md-cursor ${phase}`} aria-hidden>
                      <svg viewBox="0 0 24 24" width="22" height="22"><path d="M5 3l14 8-6 1.5L10 19z" fill="#1d1c19" stroke="#fff" strokeWidth="1.4" strokeLinejoin="round" /></svg>
                    </span>
                  </div>
                  <small className="md-fine">Example trade · nothing is sent</small>
                </div>
              </aside>
            </div>
          </div>
        </div>

        <div className="md-pick" role="tablist" aria-label="Stocks in the demo">
          {list.map((x, k) => (
            <button
              key={x.address}
              type="button"
              role="tab"
              aria-selected={k === i}
              className={k === i ? 'on' : ''}
              onClick={() => {
                setHeld(true);
                setI(k);
              }}
            >
              {x.icon ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={logoSrc(x.icon)} alt="" width={18} height={18} />
              ) : null}
              {tickerOf(x.symbol)}
            </button>
          ))}
        </div>
      </div>

      <p className="md-note">Prices and charts are live from Chainlink feeds on Base. The $100 trade is an example and nothing is sent.</p>
    </section>
  );
}
