'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

import type { LSquad, LStock } from '@/lib/landing';

import { Phone } from './Phone';

const STEPS = ['Squads', 'Stocks', 'Portfolio'];
const EVERY_MS = 4_500;
const HOLD_MS = 12_000;

export function Hero({ stocks, squads, testnet }: { stocks: LStock[]; squads: LSquad[]; testnet: boolean }) {
  const [step, setStep] = useState(0);
  // After someone picks a step, leave it alone for a while before the tour moves on.
  const hold = useRef(0);

  useEffect(() => {
    const t = setInterval(() => {
      if (Date.now() < hold.current || document.hidden) return;
      setStep((s) => (s + 1) % STEPS.length);
    }, EVERY_MS);
    return () => clearInterval(t);
  }, []);

  const pick = (i: number) => {
    hold.current = Date.now() + HOLD_MS;
    setStep(i);
  };

  return (
    <section className="lp-panel gold lp-hero">
      <div className="lp-panel-in">
        <div className="lp-copy">
          <div className="lp-eyebrow"><span>{testnet ? 'Tokenized stocks on Base · squads on the test network' : 'Tokenized stocks on Base'}</span></div>
          <h1><span>Own stocks.</span><span>With your people.</span></h1>
          <p className="lp-lead">
            Ask for a mix and approve it from your wallet. Start a squad, send one link, and split one purchase. Everyone’s
            shares land in their own wallet, and the proof is on Base.
          </p>
          <div className="lp-cta">
            <Link href="/dashboard" className="lp-btn solid">Open web app</Link>
            <a href="#how" className="lp-btn ghost">See how it works</a>
          </div>
          <small className="lp-fine">
            Tokenized stocks track a company’s price. They give no ownership or voting rights in the company. Not investment advice.
          </small>
        </div>
        <div className="lp-visual">
          <Phone step={step} stocks={stocks} squads={squads} />
        </div>
      </div>
      <ol className="lp-marks" aria-label="App tour">
        {STEPS.map((name, i) => (
          <li key={name} className={i === step ? 'on' : ''}>
            <button type="button" onClick={() => pick(i)} aria-current={i === step ? 'step' : undefined}>
              <b>{`0${i + 1}`}</b><span>{name}</span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
