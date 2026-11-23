'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, ApiError, type XQuote } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ensureCanTrade, useTradeGate } from '@/lib/eligibility';
import { TradeBlocked } from '@/components/Residence';
import { ReceiptLinks } from '@/components/ReceiptLinks';
import { useT } from '@/lib/i18n';
import { isUserCancel, sendCalls } from '@/lib/wallet';
import { price, short, tickerOf, tokenAmount, usd } from './fmt';
import { SIcon } from './icons';

const CHIPS = [10, 25, 50, 100];
const MIN_USD = 1;
const MAX_USD = 10_000;

type Done = { requestId: string; baseTx: string | null; solanaTx: string | null; status: string };

/**
 * Buy a stock that's bought on Solana. Paid with USDC from the Base wallet in one approval; Relay delivers the
 * xStock to the Solana address the person's Stokd app linked (a Base Account can't hold Solana assets).
 * Buy only: there is no way to sell an xStock from here yet, so no Sell tab is shown.
 */
export function XStockTrade({ mint, symbol, unitPrice }: { mint: string; symbol: string; unitPrice: number | null }) {
  const t = useT();
  const { status, address: me, signIn, signingIn, error: signInError } = useAuth();
  const signedIn = status === 'in' && !!me;
  const gate = useTradeGate('xstocks');
  const ticker = tickerOf(symbol);
  // The xStock's own decimals (a Base-listed stock's token can differ), to read the quote in shares.
  const list = useQuery({ queryKey: ['xstocks'], queryFn: api.xstocks, staleTime: 60_000 });
  const decimals = list.data?.find((x) => x.mint === mint)?.decimals ?? null;
  const solana = useQuery({ queryKey: ['linked-solana'], queryFn: api.linkedSolana, enabled: signedIn });

  const [text, setText] = useState('');
  const [quote, setQuote] = useState<XQuote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const dollars = Number(text);
  const units = dollars >= MIN_USD && dollars <= MAX_USD ? String(Math.round(dollars * 1e6)) : null;
  const shares = quote && decimals != null ? Number(quote.amountOut) / 10 ** decimals : null;

  // Price the amount after a short pause; a newer amount cancels the older request.
  useEffect(() => {
    setQuote(null);
    setProblem(null);
    if (!units || done) {
      setQuoting(false);
      return;
    }
    setQuoting(true);
    const ctl = new AbortController();
    const timer = setTimeout(() => {
      api.xstockQuote(mint, units, ctl.signal).then(
        (q) => {
          setQuote(q);
          setQuoting(false);
        },
        (err) => {
          if (ctl.signal.aborted) return;
          setProblem(err instanceof ApiError ? err.message : t('stock.trade.quoteError'));
          setQuoting(false);
        },
      );
    }, 400);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [units, mint, done, t]);

  // After paying, follow the order until Relay has delivered (or refunded).
  useEffect(() => {
    if (!done || done.status !== 'pending') return;
    const timer = setInterval(async () => {
      const o = (await api.xorders().catch(() => [])).find((x) => x.requestId === done.requestId);
      if (o && (o.status !== 'pending' || o.baseTx !== done.baseTx)) setDone({ requestId: o.requestId, baseTx: o.baseTx, solanaTx: o.solanaTx, status: o.status });
    }, 4000);
    return () => clearInterval(timer);
  }, [done]);

  const buy = async () => {
    if (!units || !me) return;
    if (!(await ensureCanTrade('xstocks'))) return;
    setBusy(true);
    setProblem(null);
    try {
      const order = await api.xstockBuy(mint, units);
      await sendCalls(me, order.calls);
      const s = await api.recordXOrder({ requestId: order.requestId, mint, amountIn: units, amountOut: order.quote.amountOut }).catch(() => null);
      setDone({ requestId: order.requestId, baseTx: s?.baseTx ?? null, solanaTx: s?.solanaTx ?? null, status: s?.status ?? 'pending' });
    } catch (err) {
      if (!isUserCancel(err)) setProblem(err instanceof Error ? err.message : t('stock.trade.failed'));
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    const ok = done.status === 'success';
    const pending = done.status === 'pending';
    return (
      <section className="tm-card tm-trade">
        <div className="tm-done">
          <div className={`tm-done-ic ${ok ? 'up' : pending ? 'gold' : ''}`}><SIcon name={ok ? 'check' : pending ? 'bolt' : 'swap'} size={26} stroke={2.2} /></div>
          <div className="tm-done-t">{ok ? t('stock.xtrade.arrived', { symbol: ticker }) : pending ? t('stock.xtrade.paid') : t('stock.xtrade.refunded')}</div>
          <div className="tm-done-s">{pending ? t('stock.xtrade.wait') : t('stock.xtrade.proof')}</div>
          {done.baseTx && <a className="tm-link" href={`https://basescan.org/tx/${done.baseTx}`} target="_blank" rel="noreferrer">{t('stock.xtrade.proofPay')} <SIcon name="external" size={13} /></a>}
          {done.solanaTx && <a className="tm-link" href={`https://solscan.io/tx/${done.solanaTx}`} target="_blank" rel="noreferrer">{t('stock.xtrade.proofDelivery')} <SIcon name="external" size={13} /></a>}
          <ReceiptLinks order={done} solana={solana.data} follow />
          <button className="tm-btn full" onClick={() => { setDone(null); setText(''); }}>{t('stock.trade.again')}</button>
        </div>
      </section>
    );
  }

  if (gate.blocked) {
    return (
      <section className="tm-card tm-trade">
        <TradeBlocked reason={gate.blocked} />
      </section>
    );
  }

  const label = !units
    ? dollars > MAX_USD ? t('stock.trade.enterAmount') : t('stock.trade.minBuy', { amount: `$${MIN_USD}` })
    : quoting ? t('stock.trade.gettingPrice') : t('stock.trade.buySymbol', { symbol: ticker });

  return (
    <section className="tm-card tm-trade">
      <div className="tm-side one" role="tablist" aria-label={t('stock.trade.side')}>
        <button role="tab" aria-selected className="on buy">{t('stock.trade.buy')}</button>
      </div>

      <div className="tm-field">
        <div className="tm-field-top"><span>{t('stock.trade.youPay')}</span></div>
        <label className="tm-input big">
          <span className="pre">$</span>
          <input
            inputMode="decimal"
            placeholder="0"
            value={text}
            disabled={busy}
            aria-label={t('stock.trade.amountUsd')}
            onChange={(e) => {
              const v = e.target.value.replace(/[^0-9.]/g, '');
              const [whole = '', frac] = v.split('.');
              if (whole.length > 5 || (frac !== undefined && frac.length > 2) || v.split('.').length > 2) return;
              setText(v);
            }}
          />
          <span className="unit">USDC</span>
        </label>
        <div className="tm-chips">
          {CHIPS.map((c) => (
            <button key={c} disabled={busy} className={text === String(c) ? 'on' : ''} onClick={() => setText(String(c))}>${c}</button>
          ))}
        </div>
      </div>

      <div className="tm-recv">
        <span>{t('stock.trade.youReceive')}</span>
        <b className={`num ${quoting ? 'tm-pulse' : ''}`}>{shares == null ? (quoting ? '…' : '—') : `${tokenAmount(shares)} ${ticker}`}</b>
      </div>

      {quote ? (
        <dl className="tm-details">
          <div><dt>{t('stock.xtrade.worth')}</dt><dd className="num">{usd(quote.valueOutUsd)}</dd></div>
          <div><dt>{t('stock.xtrade.cost')}</dt><dd className="num">{quote.costPct == null ? '—' : `${quote.costPct}%`}</dd></div>
          {solana.data && <div><dt>{t('stock.xtrade.keptAt')}</dt><dd className="num">{short(solana.data)}</dd></div>}
        </dl>
      ) : unitPrice != null ? (
        <div className="tm-indic num"><span>{t('stock.trade.rate')}</span><b>{t('stock.trade.rateValue', { symbol: ticker, price: price(unitPrice) })}</b></div>
      ) : null}

      {!signedIn ? (
        <div className="tm-signin">
          <div className="s wrap">{t('stock.trade.signInBody')}</div>
          <button className="tm-btn full" onClick={signIn} disabled={signingIn}>{signingIn ? t('stock.trade.waitingPasskey') : t('stock.trade.signIn')}</button>
          {signInError && <div className="err">{signInError}</div>}
        </div>
      ) : solana.data === null ? (
        // No Solana address linked yet: the Stokd app makes one from the same 12 words.
        <div className="tm-note">{t('stock.xtrade.needApp')}</div>
      ) : (
        <>
          <button className="tm-btn full buy" disabled={!units || !quote || quoting || busy || !solana.data} onClick={buy}>
            {busy ? <><span className="tm-spin" />{t('stock.trade.confirmPasskey')}</> : label}
          </button>
          {problem && <div className="tm-note bad">{problem}</div>}
        </>
      )}
      <div className="tm-fine center">{t('stock.xtrade.fine')}</div>
    </section>
  );
}
