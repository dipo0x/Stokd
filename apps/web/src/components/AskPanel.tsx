'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';

import { Icon } from '@/components/Icon';
import { Mark } from '@/components/Mark';
import { MixCard, ReviewMix } from '@/components/MixCard';
import { api, ApiError, type Mix } from '@/lib/api';
import { suggestionsFor, type Suggestion } from '@/lib/askHelp';
import { useT } from '@/lib/i18n';

const KEY = 'stokd:ask-open';

/** A question and what came back: a written answer (how Stokd works) or a mix from Ask Stokd. */
type Turn = { id: number; prompt: string; answer?: string; mix: Mix | null; error: string | null };

// ---------------------------------------------------------------- open / closed, shared by the whole app

let open: boolean | null = null;
const listeners = new Set<() => void>();
function read() {
  if (open !== null) return open;
  try {
    const saved = localStorage.getItem(KEY);
    // Open by default only where it docks beside the page with room to spare (wider than an iPad in landscape);
    // closed where it would cover the page.
    open = saved === null ? window.matchMedia('(min-width: 1280px)').matches : saved === '1';
  } catch {
    open = true;
  }
  return open;
}
export function setAskOpen(next: boolean) {
  open = next;
  try {
    localStorage.setItem(KEY, next ? '1' : '0');
  } catch {}
  listeners.forEach((l) => l());
}
export function useAskOpen() {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    read,
    () => false,
  );
}

/**
 * Ask Stokd as an assistant that is always there: docked on the right of every page, or a floating button when
 * hidden. The conversation lives here, so it carries on as you move between pages.
 */
export function AskPanel() {
  const t = useT();
  const isOpen = useAskOpen();
  const tweaks = [t('ask.tweak.equal'), t('ask.tweak.use', { amount: '$25' }), t('ask.tweak.use', { amount: '$100' })];
  const stocks = useQuery({ queryKey: ['stocks'], queryFn: api.stocks });
  const [text, setText] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<Mix | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const next = useRef(1);
  const latest = [...turns].reverse().find((x) => x.mix)?.mix ?? null;

  // The questions change with the page: squads on Squads, buying on Stocks, the ticker on a stock's own page.
  const path = usePathname() ?? '/';
  const { items } = suggestionsFor(path);
  const here = path.match(/^\/stocks\/([^/?#]+)/)?.[1]?.toLowerCase();
  const symbol = (here && stocks.data?.find((s) => s.address.toLowerCase() === here)?.symbol.replace(/c$/, '')) || 'this stock';
  const labelOf = (s: Suggestion) => (s.kind === 'answer' ? t(s.q, { symbol }) : t(s.prompt, { symbol }));
  const pick = (s: Suggestion) => {
    if (busy) return;
    if (s.kind === 'ask') return void ask(labelOf(s));
    const id = next.current++;
    setTurns((x) => [...x, { id, prompt: labelOf(s), answer: t(s.a, { symbol }), mix: null, error: null }]);
  };
  const asked = new Set(turns.map((x) => x.prompt));
  const more = items.filter((s) => !asked.has(labelOf(s)));

  useEffect(() => {
    end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [turns.length, busy]);

  useEffect(() => {
    if (isOpen) setTimeout(() => input.current?.focus(), 50);
  }, [isOpen]);

  const ask = async (prompt: string) => {
    const clean = prompt.trim();
    if (!clean || busy) return;
    setText('');
    const id = next.current++;
    setTurns((x) => [...x, { id, prompt: clean, mix: null, error: null }]);
    setBusy(true);
    try {
      const { mix } = await api.ask({ prompt: clean, budgetUsd: latest?.budgetUsd, current: latest?.lines.map((l) => ({ address: l.address, pct: l.pct })) });
      setTurns((x) => x.map((y) => (y.id === id ? { ...y, mix } : y)));
    } catch (err) {
      setTurns((x) => x.map((y) => (y.id === id ? { ...y, error: err instanceof ApiError ? err.message : t('ask.error') } : y)));
    } finally {
      setBusy(false);
    }
  };

  const iconOf = (a: string) => stocks.data?.find((s) => s.address.toLowerCase() === a.toLowerCase())?.icon ?? null;

  if (!isOpen) {
    return (
      <button className="ask-fab" onClick={() => setAskOpen(true)} aria-label={t('ask.panel.open')}>
        <span className="ask-fab-mark"><Mark size={16} /></span>
        <span>{t('ask.panel.open')}</span>
      </button>
    );
  }

  return (
    <aside className="askp" aria-label={t('ask.title')}>
      <header className="askp-head">
        <span className="askp-mark"><Mark size={15} /></span>
        <div className="col">
          <div className="t">{t('ask.title')}</div>
          <div className="s"><i className="askp-live" />{t('ask.panel.sub')}</div>
        </div>
        {turns.length > 0 && (
          <button className="askp-icon" onClick={() => setTurns([])} title={t('ask.panel.new')} aria-label={t('ask.panel.new')}><Icon name="plus" size={18} /></button>
        )}
        <button className="askp-icon" onClick={() => setAskOpen(false)} title={t('ask.panel.hide')} aria-label={t('ask.panel.hide')}><Icon name="close" size={18} /></button>
      </header>

      <div className="askp-thread">
        {turns.length === 0 && (
          <div className="askp-intro">
            <p>{t('ask.sub')}</p>
            <div className="askp-starters">
              {items.map((s) => (
                <button key={labelOf(s)} className="askp-starter" onClick={() => pick(s)}>
                  {labelOf(s)}
                  {s.kind === 'ask' && <span className="askp-starter-tag">{t('ask.panel.mixTag')}</span>}
                </button>
              ))}
            </div>
            <div className="s" style={{ whiteSpace: 'normal', marginTop: 4 }}>{t('ask.disclaimer')}</div>
          </div>
        )}
        {turns.map((turn, i) => {
          const last = i === turns.length - 1;
          return (
            <div key={turn.id} className="ask-turn">
              <div className="ask-you">{turn.prompt}</div>
              {turn.answer ? (
                <div className="askp-answer">{turn.answer}</div>
              ) : turn.mix ? (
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
                <div className="askp-typing"><i /><i /><i /></div>
              )}
            </div>
          );
        })}
        <div ref={end} />
      </div>

      {turns.length > 0 && more.length > 0 && !busy && (
        <div className="askp-more">
          {more.slice(0, 3).map((s) => (
            <button key={labelOf(s)} className="pill" onClick={() => pick(s)}>{labelOf(s)}</button>
          ))}
        </div>
      )}

      <form className="askp-composer" onSubmit={(e) => { e.preventDefault(); ask(text); }}>
        <input ref={input} className="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={latest ? t('ask.placeholderChange') : t('ask.placeholder')} disabled={busy} maxLength={400} />
        <button className="askp-send" type="submit" disabled={busy || !text.trim()} aria-label={t('ask.send')}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 19V5M5 12l7-7 7 7" /></svg>
        </button>
      </form>

      {review && <ReviewMix mix={review} iconOf={iconOf} onClose={() => setReview(null)} />}
    </aside>
  );
}
