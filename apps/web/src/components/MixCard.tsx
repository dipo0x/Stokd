'use client';

import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';

import { Logo } from '@/components/ui';
import { api, type Mix } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ensureCanTrade } from '@/lib/eligibility';
import { usdc } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { isUserCancel, sendCalls } from '@/lib/wallet';

/** One colour per line of a mix, from the theme so it reads in light and dark. */
export const MIX_COLORS = ['var(--sage)', 'var(--up)', 'var(--violet)', 'var(--sky)', 'var(--amber)', 'var(--gold-soft)'];

export type IconOf = (address: string) => string | null;

/** A logo lookup from the cached stock list. */
export function useStockIcons(): IconOf {
  const stocks = useQuery({ queryKey: ['stocks'], queryFn: api.stocks });
  return (a: string) => stocks.data?.find((s) => s.address.toLowerCase() === a.toLowerCase())?.icon ?? null;
}

/** A Stokd mix: title, summary, the split bar and one row per stock. Footer actions go in `children`. */
export function MixCard({ mix, iconOf, dim, children }: { mix: Mix; iconOf: IconOf; dim?: boolean; children?: ReactNode }) {
  return (
    <div className={`card mix ${dim ? 'dim' : ''}`}>
      <div className="t" style={{ fontSize: 18 }}>{mix.title}</div>
      <div className="s" style={{ marginTop: 4, whiteSpace: 'normal' }}>{mix.summary}</div>
      <div className="mix-bar">{mix.lines.map((l, j) => <i key={l.address} style={{ flex: l.pct, background: MIX_COLORS[j % MIX_COLORS.length] }} />)}</div>
      {mix.lines.map((l, j) => (
        <div key={l.address} className="row" style={{ padding: '12px 0' }}>
          <Logo icon={iconOf(l.address)} symbol={l.symbol} />
          <div className="col">
            <div className="t"><span>{l.symbol}</span> <i className="dot" style={{ background: MIX_COLORS[j % MIX_COLORS.length] }} /> <span className="mute">{l.pct}%</span></div>
            <div className="s" style={{ whiteSpace: 'normal' }}>{l.reason}</div>
          </div>
          <div className="t num">${((mix.budgetUsd * l.pct) / 100).toFixed(2)}</div>
        </div>
      ))}
      {children}
    </div>
  );
}

type Phase = 'idle' | 'quoting' | 'sending' | 'done';

/** Review a mix and buy it from your own wallet: one quote per line, one passkey approval. */
export function ReviewMix({ mix, iconOf, onClose }: { mix: Mix; iconOf: IconOf; onClose: () => void }) {
  const { address } = useAuth();
  const t = useT();
  const wallet = useQuery({ queryKey: ['wallet'], queryFn: () => api.wallet(), refetchInterval: 20_000 });
  const [phase, setPhase] = useState<Phase>('idle');
  const [problem, setProblem] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);

  const units = (pct: number) => BigInt(Math.round((mix.budgetUsd * pct) / 100) * 1_000_000).toString();
  const total = mix.lines.reduce((a, l) => a + Math.round((mix.budgetUsd * l.pct) / 100), 0);
  const short = wallet.data != null && BigInt(total) * 1_000_000n > BigInt(wallet.data.usdc);

  const approve = async () => {
    if (!address) return;
    if (!(await ensureCanTrade('base'))) return;
    setProblem(null);
    setPhase('quoting');
    try {
      const calls = [];
      for (const l of mix.lines) calls.push(...(await api.swapCalls(l.address, units(l.pct))).calls);
      setPhase('sending');
      const id = await sendCalls(address, calls);
      setSent(id);
      setPhase('done');
    } catch (err) {
      setPhase('idle');
      if (isUserCancel(err)) return;
      setProblem(err instanceof Error ? err.message : t('mix.review.failed'));
    }
  };

  // Portalled to the body so no containing block (a scroller, a container query) can clip the fixed overlay.
  return createPortal(
    <div className="modal" onClick={() => phase !== 'sending' && onClose()}>
      <div className="card modal-box" onClick={(e) => e.stopPropagation()}>
        {phase === 'done' ? (
          <>
            <div className="t" style={{ fontSize: 22 }}>{t('mix.sent.title')}</div>
            <div className="s" style={{ whiteSpace: 'normal', marginTop: 6 }}>{t(mix.lines.length === 1 ? 'mix.sent.body.one' : 'mix.sent.body.other', { n: mix.lines.length })}</div>
            {sent && <div className="s" style={{ marginTop: 8 }}>{t('mix.sent.batch', { id: sent.slice(0, 10) })}</div>}
            <button className="btn" style={{ marginTop: 18, width: '100%' }} onClick={onClose}>{t('mix.done')}</button>
          </>
        ) : (
          <>
            <div className="t" style={{ fontSize: 20 }}>{mix.title}</div>
            <div className="s" style={{ marginTop: 2 }}>{t('mix.review.sub')}</div>
            <div style={{ marginTop: 14 }}>
              {mix.lines.map((l) => (
                <div key={l.address} className="row" style={{ padding: '10px 0' }}>
                  <Logo icon={iconOf(l.address)} symbol={l.symbol} />
                  <div className="col"><div className="t">{l.symbol}</div><div className="s">{t('mix.review.lineOf', { pct: l.pct, budget: `$${mix.budgetUsd}` })}</div></div>
                  <div className="t num">${((mix.budgetUsd * l.pct) / 100).toFixed(2)}</div>
                </div>
              ))}
            </div>
            <div className="row" style={{ padding: '12px 0 0' }}><div className="col"><div className="s">{t('mix.review.yourUsdc')}</div></div><div className={`t num ${short ? 'down' : ''}`}>{wallet.data ? usdc(wallet.data.usdc) : '…'}</div></div>
            <div className="s" style={{ whiteSpace: 'normal', marginTop: 10 }}>{t('mix.review.note')}</div>
            {problem && <div className="err">{problem}</div>}
            <button className="btn" style={{ marginTop: 16, width: '100%' }} disabled={phase !== 'idle' || short} onClick={approve}>
              {short
                ? t('mix.review.short')
                : phase === 'quoting'
                  ? t('mix.review.quoting')
                  : phase === 'sending'
                    ? t('common.confirmPasskey')
                    : t(mix.lines.length === 1 ? 'mix.review.approve.one' : 'mix.review.approve.other', { n: mix.lines.length, total: `$${total}` })}
            </button>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
