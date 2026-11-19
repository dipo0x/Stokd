'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';

import { Change } from '@/components/ui';
import { api, ApiError, type XQuote, type XStock } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { usd } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { isUserCancel, sendCalls } from '@/lib/wallet';

const CHIPS = [10, 25, 50, 100];

/**
 * "Beyond Base": US stocks Base doesn't have yet. Paid with USDC on Base; Relay delivers the xStock to the
 * Solana address the person's Stokd app linked (Base Account can't hold Solana assets, so the app keeps it).
 */
export function BeyondBase() {
  const t = useT();
  const list = useQuery({ queryKey: ['xstocks'], queryFn: api.xstocks, refetchInterval: 60_000 });
  const [open, setOpen] = useState<XStock | null>(null);
  if (!list.data?.length) return null;
  return (
    <section style={{ marginBottom: 26 }}>
      <div className="sec" style={{ marginTop: 0 }}>
        <div>
          <h2>{t('xstocks.title')}</h2>
          <div className="sub">{t('xstocks.sub')}</div>
        </div>
      </div>
      <div className="card flat">
        {list.data.map((s) => (
          <button key={s.mint} className="row xs-row" onClick={() => setOpen(s)}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <div className="logo">{s.logo ? <img src={s.logo} alt="" /> : s.symbol.slice(0, 3)}</div>
            <div className="col"><div className="t">{s.symbol}</div><div className="s">{s.name}</div></div>
            <div className="right"><div className="t num">{usd(s.price)}</div><div className="s"><Change value={s.change24hPct} /></div></div>
          </button>
        ))}
      </div>
      <div className="xs-fine">{t('xstocks.fine')}</div>
      {open && <BuyDialog stock={open} onClose={() => setOpen(null)} />}
    </section>
  );
}

function BuyDialog({ stock, onClose }: { stock: XStock; onClose: () => void }) {
  const t = useT();
  const { address } = useAuth();
  const solana = useQuery({ queryKey: ['linked-solana'], queryFn: api.linkedSolana });
  const [amount, setAmount] = useState('25');
  const [quote, setQuote] = useState<XQuote | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ requestId: string; baseTx: string | null; solanaTx: string | null; status: string } | null>(null);
  const dollars = Number(amount);
  const units = dollars >= 1 && dollars <= 10_000 ? String(Math.round(dollars * 1e6)) : null;
  const shares = quote ? Number(quote.amountOut) / 10 ** stock.decimals : null;

  useEffect(() => {
    if (!units || done) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      setQuote(null);
      api.xstockQuote(stock.mint, units, ctrl.signal).then(setQuote, (err) => !ctrl.signal.aborted && setError(err instanceof ApiError ? err.message : String(err)));
    }, 400);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [units, stock.mint, done]);

  // After paying, follow the order until Relay has delivered on Solana (or refunded).
  useEffect(() => {
    if (!done || done.status !== 'pending') return;
    const timer = setInterval(async () => {
      const o = (await api.xorders().catch(() => [])).find((x) => x.requestId === done.requestId);
      if (o && (o.status !== 'pending' || o.baseTx !== done.baseTx)) setDone({ requestId: o.requestId, baseTx: o.baseTx, solanaTx: o.solanaTx, status: o.status });
    }, 4000);
    return () => clearInterval(timer);
  }, [done]);

  const buy = async () => {
    if (!units || !address) return;
    setBusy(true);
    setError(null);
    try {
      const order = await api.xstockBuy(stock.mint, units);
      await sendCalls(address, order.calls);
      const s = await api.recordXOrder({ requestId: order.requestId, mint: stock.mint, amountIn: units, amountOut: order.quote.amountOut }).catch(() => null);
      setDone({ requestId: order.requestId, baseTx: s?.baseTx ?? null, solanaTx: s?.solanaTx ?? null, status: s?.status ?? 'pending' });
    } catch (err) {
      if (!isUserCancel(err)) setError(err instanceof ApiError || err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal" onClick={onClose}>
      <div className="modal-box xs-box" onClick={(e) => e.stopPropagation()}>
        <div className="xs-head">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {stock.logo && <img src={stock.logo} alt="" />}
          <div className="col"><h2>{t('xstocks.buy.title', { symbol: stock.symbol })}</h2><div className="s">{stock.name} · {usd(stock.price)}</div></div>
          <button className="askp-icon" onClick={onClose} aria-label={t('common.cancel')}>✕</button>
        </div>

        {solana.data === null ? (
          <p className="xs-note">{t('xstocks.web.needApp')}</p>
        ) : done ? (
          <div className="xs-done">
            <b>{done.status === 'success' ? t('xstocks.done.arrived', { symbol: stock.symbol }) : done.status === 'pending' ? t('xstocks.done.paid') : t('xstocks.done.refunded')}</b>
            <p>{done.status === 'pending' ? t('xstocks.done.wait') : t('xstocks.done.where')}</p>
            {done.baseTx && <a className="btn ghost sm" href={`https://basescan.org/tx/${done.baseTx}`} target="_blank" rel="noreferrer">{t('xstocks.proof.base')}</a>}
            {done.solanaTx && <a className="btn ghost sm" href={`https://solscan.io/tx/${done.solanaTx}`} target="_blank" rel="noreferrer">{t('xstocks.proof.solana')}</a>}
          </div>
        ) : (
          <>
            <div className="xs-amount">$<input className="num" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} maxLength={7} /></div>
            <div className="xs-chips">
              {CHIPS.map((c) => <button key={c} className={`pill ${dollars === c ? 'gold' : ''}`} onClick={() => setAmount(String(c))}>${c}</button>)}
            </div>
            <div className="xs-quote">
              <div><span>{t('xstocks.q.get')}</span><b className="num">{shares != null ? `${shares.toLocaleString('en-US', { maximumFractionDigits: 6 })} ${stock.symbol}` : '…'}</b></div>
              <div><span>{t('xstocks.q.worth')}</span><b className="num">{quote ? usd(quote.valueOutUsd) : '…'}</b></div>
              <div><span>{t('xstocks.q.cost')}</span><b className="num">{quote ? `${quote.costPct ?? '–'}%` : '…'}</b></div>
              <div><span>{t('xstocks.q.where')}</span><b className="num">{solana.data ? `${solana.data.slice(0, 4)}…${solana.data.slice(-4)}` : '…'}</b></div>
            </div>
            {error && <div className="err">{error}</div>}
            <button className="btn" style={{ width: '100%', marginTop: 16 }} onClick={buy} disabled={!units || !quote || busy || !solana.data}>
              {busy ? t('xstocks.step.sign') : t('xstocks.buy.cta', { amount: usd(dollars, dollars % 1 ? 2 : 0) })}
            </button>
            <p className="xs-note">{t('xstocks.buy.fine')}</p>
          </>
        )}
      </div>
    </div>
  );
}
