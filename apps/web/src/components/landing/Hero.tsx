'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

import type { LSquad, LStock } from '@/lib/landing';

import { Phone } from './Phone';

const STEPS = [
  { kicker: 'SQUADS', title: 'Own stocks.\nWith your people.', body: 'Start a squad, send one link, and split one purchase. Everyone’s shares land in their own wallet.' },
  { kicker: 'STOCKS', title: 'Real stocks.\nReal prices.', body: 'Tokenized US stocks on Base, priced from live feeds. Pick a stock and buy on its own or with a squad.' },
  { kicker: 'PORTFOLIO', title: 'Yours.\nNo seed phrase.', body: 'Sign in with a passkey. Your shares stay in a wallet only you control, and the proof is on-chain.' },
];

export function Hero({ stocks, squads }: { stocks: LStock[]; squads: LSquad[] }) {
  const [step, setStep] = useState(0);
  const marks = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => e.isIntersecting && setStep(Number((e.target as HTMLElement).dataset.step))),
      { rootMargin: '-45% 0px -45% 0px' },
    );
    marks.current.forEach((m) => m && io.observe(m));
    return () => io.disconnect();
  }, []);

  const s = STEPS[step]!;
  return (
    <section className="lp-hero" data-step={step}>
      <div className="lp-track">
        {STEPS.map((_, i) => (
          <div key={i} data-step={i} ref={(el) => { marks.current[i] = el; }} className="lp-mark" />
        ))}
      </div>
      <div className="lp-stage">
        <div className="lp-panel">
          <div className="lp-copy">
            <div className="lp-kicker"><i />{s.kicker}</div>
            <h1 key={step}>{s.title.split('\n').map((l, i) => <span key={i}>{l}</span>)}</h1>
            <p key={`p${step}`}>{s.body}</p>
            <div className="lp-cta">
              <Link href="/dashboard" className="lp-btn dark">Open web app</Link>
              <span className="lp-btn ghost">iOS app: coming soon</span>
            </div>
            <small className="lp-fine">Tokenized stocks track a company’s price. They give no ownership or voting rights in the company.</small>
          </div>
          <Phone step={step} stocks={stocks} squads={squads} />
          <div className="lp-dots">
            {STEPS.map((_, i) => <i key={i} className={i === step ? 'on' : ''}>{`0${i + 1}`}</i>)}
          </div>
        </div>
      </div>
    </section>
  );
}
