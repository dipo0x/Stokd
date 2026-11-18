'use client';

import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';

import { MixCard, ReviewMix } from '@/components/MixCard';
import { Skel } from '@/components/ui';
import { api, ApiError, type Mix } from '@/lib/api';
import { useT, type Key } from '@/lib/i18n';

const STARTERS: Key[] = ['ask.starter.chips', 'ask.starter.calm', 'ask.starter.bigFive', 'ask.starter.movers'];

type Turn = { id: number; prompt: string; mix: Mix | null; error: string | null };

/** Ask Stokd on the web: the same agent as the app. It proposes, you review, your passkey approves. */
export default function AskPage() {
  const t = useT();
  const tweaks = [t('ask.tweak.equal'), t('ask.tweak.use', { amount: '$25' }), t('ask.tweak.use', { amount: '$100' })];
  const stocks = useQuery({ queryKey: ['stocks'], queryFn: api.stocks });
  const [text, setText] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<Mix | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const next = useRef(1);
  const latest = [...turns].reverse().find((t) => t.mix)?.mix ?? null;

  useEffect(() => {
    end.current?.scrollIntoView({ behavior: 'smooth' });
  }, [turns.length, busy]);

  const ask = async (prompt: string) => {
    const clean = prompt.trim();
    if (!clean || busy) return;
    setText('');
    const id = next.current++;
    setTurns((t) => [...t, { id, prompt: clean, mix: null, error: null }]);
    setBusy(true);
    try {
      const { mix } = await api.ask({ prompt: clean, budgetUsd: latest?.budgetUsd, current: latest?.lines.map((l) => ({ address: l.address, pct: l.pct })) });
      setTurns((t) => t.map((x) => (x.id === id ? { ...x, mix } : x)));
    } catch (err) {
      setTurns((prev) => prev.map((x) => (x.id === id ? { ...x, error: err instanceof ApiError ? err.message : t('ask.error') } : x)));
    } finally {
      setBusy(false);
    }
  };

  const iconOf = (a: string) => stocks.data?.find((s) => s.address.toLowerCase() === a.toLowerCase())?.icon ?? null;

  return (
    <>
      <div className="head">
        <div><h1>{t('ask.title')}</h1><div className="sub">{t('ask.sub')}</div></div>
      </div>

      <div className="ask">
        <div className="ask-thread">
          {turns.length === 0 && (
            <div className="ask-intro">
              <div className="ask-starters">
                {STARTERS.map((k) => <button key={k} className="btn ghost" onClick={() => ask(t(k))}>{t(k)}</button>)}
              </div>
              <div className="s" style={{ marginTop: 14 }}>{t('ask.disclaimer')}</div>
            </div>
          )}
          {turns.map((turn, i) => {
            const last = i === turns.length - 1;
            return (
              <div key={turn.id} className="ask-turn">
                <div className="ask-you">{turn.prompt}</div>
                {turn.mix ? (
                  <MixCard mix={turn.mix} iconOf={iconOf} dim={!last}>
                    {last && !busy && (
                      <>
                        <div className="ask-tweaks">
                          {[...turn.mix.suggestions, ...tweaks.filter((x) => !turn.mix!.suggestions.includes(x))].map((s) => (
                            <button key={s} className="pill" onClick={() => ask(s)}>{s}</button>
                          ))}
                        </div>
                        <button className="btn" style={{ marginTop: 14, width: '100%' }} onClick={() => setReview(turn.mix)}>
                          {t('mix.reviewBuy', { budget: `$${turn.mix.budgetUsd}` })}
                        </button>
                      </>
                    )}
                  </MixCard>
                ) : turn.error ? (
                  <div className="err">{turn.error}</div>
                ) : (
                  <div className="s">{t('ask.reading')}</div>
                )}
              </div>
            );
          })}
          <div ref={end} />
        </div>

        <form className="ask-composer" onSubmit={(e) => { e.preventDefault(); ask(text); }}>
          <input className="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={latest ? t('ask.placeholderChange') : t('ask.placeholder')} disabled={busy} maxLength={400} />
          <button className="btn" type="submit" disabled={busy || !text.trim()}>{t('ask.send')}</button>
        </form>
      </div>

      {review && <ReviewMix mix={review} iconOf={iconOf} onClose={() => setReview(null)} />}
      {stocks.isLoading && turns.length === 0 && <Skel h={0} />}
    </>
  );
}
