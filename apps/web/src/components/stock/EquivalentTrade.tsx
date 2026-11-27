'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, ApiError, type Equivalent, type EquivalentOrder, type EquivalentQuote, type StockEquivalent, type TradeRoute } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useBuying } from '@/lib/buying';
import { ensureCanTrade, useTradeGate } from '@/lib/eligibility';
import { TradeBlocked } from '@/components/Residence';
import { ReceiptLinks } from '@/components/ReceiptLinks';
import { useT, type Key } from '@/lib/i18n';
import { isUserCancel, sendCalls } from '@/lib/wallet';
import { price, resumeTime, short, tickerOf, tokenAmount, usd } from './fmt';
import { SIcon } from './icons';
import { XStockTrade } from './XStockTrade';

const CHIPS = [10, 25, 50, 100];
const MIN_USD = 1;
const MAX_USD = 10_000;
const SOURCE: Record<string, Key> = {
  chainlink: 'stock.eq.source.chainlink',
  nasdaq: 'stock.eq.source.nasdaq',
  pool: 'stock.eq.source.pool',
  jupiter: 'stock.eq.source.jupiter',
  relay: 'stock.eq.source.relay',
};
/** Orders that are finished: nothing more will change on their own. */
const FINAL = (o: EquivalentOrder) => o.stage === 'done' || o.stage === 'returned' || (o.stage == null && o.status !== 'pending');

const opensAtText = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : null;

/**
 * Buy a stock with no market on Base as another issuer's 1:1 token on Solana: Ondo (two approvals: pay on Base
 * here, then the linked phone signs the Solana step), Backpack or an xStock (one approval, delivered by Relay).
 * The token is always labelled as that issuer's, never as the Coinbase token. Falls back to the xStocks-only
 * panel when the server has no equivalents endpoint yet.
 */
export function EquivalentTrade({ mint, symbol, unitPrice, hint }: { mint: string; symbol: string; unitPrice: number | null; hint?: StockEquivalent | null }) {
  const eq = useQuery({ queryKey: ['equivalent', mint], queryFn: () => api.equivalent(mint), staleTime: 30_000, retry: false });
  if (eq.isError) return <XStockTrade mint={mint} symbol={symbol} unitPrice={unitPrice} />;
  const e = eq.data?.equivalent;
  if (!e) return <section className="tm-card"><div className="skel" style={{ height: 420 }} /></section>;
  return <EquivalentPanel e={e} symbol={symbol} unitPrice={unitPrice ?? hint?.price ?? null} />;
}

function EquivalentPanel({ e, symbol, unitPrice }: { e: Equivalent; symbol: string; unitPrice: number | null }) {
  const t = useT();
  const { status, address: me, signIn, signingIn, error: signInError } = useAuth();
  const signedIn = status === 'in' && !!me;
  const route = e.issuer as TradeRoute;
  const gate = useTradeGate(route);
  const ondo = e.route === 'ondo';
  const ticker = tickerOf(symbol);
  const solana = useQuery({ queryKey: ['linked-solana'], queryFn: api.linkedSolana, enabled: signedIn });
  // Ondo orders started here (or on the phone) that wait for the phone's approval.
  const waiting = useQuery({
    queryKey: ['equivalent-orders', 'pending'],
    queryFn: () => api.equivalentOrders(true),
    enabled: signedIn && ondo,
    refetchInterval: 15_000,
  });
  const waitingHere = waiting.data?.find((o) => o.mint === e.mint) ?? null;

  const [text, setText] = useState('');
  const [quote, setQuote] = useState<EquivalentQuote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [order, setOrder] = useState<EquivalentOrder | null>(null);
  const dollars = Number(text);
  const units = dollars >= MIN_USD && dollars <= MAX_USD ? String(Math.round(dollars * 1e6)) : null;
  const shares = quote ? Number(quote.amountOut) / 10 ** e.decimals : null;
  const closed = ondo && !e.tradingOpen;
  // Buying is paused for every stock at once: don't price an order that can't be placed.
  const buyingNow = useBuying();
  const paused = buyingNow.paused || !!quote?.buyingPaused;

  // Price the amount after a short pause; a newer amount cancels the older request.
  useEffect(() => {
    setQuote(null);
    setProblem(null);
    if (!units || order || closed || buyingNow.paused) {
      setQuoting(false);
      return;
    }
    setQuoting(true);
    const ctl = new AbortController();
    const timer = setTimeout(() => {
      api.equivalentQuote(e.mint, units, ctl.signal).then(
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
  }, [units, e.mint, order, closed, buyingNow.paused, t]);

  // Follow the order until it's finished: Relay's delivery, or every stage of an Ondo order.
  useEffect(() => {
    if (!order || FINAL(order)) return;
    const timer = setInterval(async () => {
      const o = await api.equivalentOrder(order.requestId).catch(() => null);
      if (o) setOrder(o);
    }, 4000);
    return () => clearInterval(timer);
  }, [order]);

  const buy = async () => {
    if (!units || !me) return;
    if (!(await ensureCanTrade(route))) return;
    setBusy(true);
    setProblem(null);
    try {
      if (ondo) {
        const started = await api.startOndo(e.mint, units);
        await sendCalls(me, started.calls);
        setOrder(await api.equivalentOrder(started.requestId).catch(() => pendingOrder(started.requestId, e, units, 'bridging')));
      } else {
        const built = await api.equivalentBuy(e.mint, units);
        await sendCalls(me, built.calls);
        await api.recordEquivalentOrder({ requestId: built.requestId, mint: e.mint, amountIn: units, amountOut: built.quote.amountOut, origin: 'web' }).catch(() => null);
        setOrder(await api.equivalentOrder(built.requestId).catch(() => pendingOrder(built.requestId, e, units, null)));
      }
    } catch (err) {
      if (!isUserCancel(err)) setProblem(err instanceof Error ? err.message : t('stock.trade.failed'));
    } finally {
      setBusy(false);
    }
  };

  if (order) {
    return (
      <section className="tm-card tm-trade">
        <OrderState order={order} e={e} ticker={ticker} solana={solana.data ?? null} onClose={() => { setOrder(null); setText(''); }} />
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

  const label = closed
    ? t('stock.eq.closed')
    : !units
      ? dollars > MAX_USD ? t('stock.trade.enterAmount') : t('stock.trade.minBuy', { amount: `$${MIN_USD}` })
      : quoting ? t('stock.trade.gettingPrice') : t('stock.trade.buySymbol', { symbol: e.symbol });
  const source = e.referenceSource ? SOURCE[e.referenceSource] : undefined;

  return (
    <section className="tm-card tm-trade">
      <div className="tm-side one" role="tablist" aria-label={t('stock.trade.side')}>
        <button role="tab" aria-selected className="on buy">{t('stock.trade.buy')}</button>
      </div>

      <EquivalentLabel e={e} ticker={ticker} />

      {waitingHere && (
        <div className="tm-eq-wait">
          <SIcon name="bolt" size={15} />
          <div>
            <b>{t('stock.eq.waiting')}</b>
            <span>{t('stock.eq.waitingBody', { symbol: e.symbol })}</span>
          </div>
          <button className="tm-link sm" onClick={() => setOrder(waitingHere)}>{t('stock.eq.show')}</button>
        </div>
      )}

      {closed ? (
        <div className="tm-note">
          {t('stock.eq.hours245')}
          {opensAtText(e.opensAt) && <><br /><b>{t('stock.eq.opens', { time: opensAtText(e.opensAt)! })}</b></>}
        </div>
      ) : (
        <>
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
                onChange={(ev) => {
                  const v = ev.target.value.replace(/[^0-9.]/g, '');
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
            <b className={`num ${quoting ? 'tm-pulse' : ''}`}>{shares == null ? (quoting ? '…' : '—') : `${tokenAmount(shares)} ${e.symbol}`}</b>
          </div>

          {paused && !quote && <div className="tm-note">{t('stock.trade.buyingPaused', { when: resumeTime(buyingNow.resumesAt) })}</div>}

          {quote ? (
            <>
            <dl className="tm-details">
              <div><dt>{t('stock.xtrade.worth')}</dt><dd className="num">{usd(quote.valueOutUsd)}</dd></div>
              <div><dt>{t('stock.xtrade.cost')}</dt><dd className="num">{quote.costPct == null ? '—' : `${quote.costPct}%`}</dd></div>
              {source && <div><dt>{t('stock.eq.pricedAgainst')}</dt><dd>{t(source)}</dd></div>}
              {solana.data && <div><dt>{t('stock.eq.arrivesAt')}</dt><dd className="num">{short(solana.data)}</dd></div>}
            </dl>
            {quote.buyingPaused ? (
              <div className="tm-note">{t('stock.trade.buyingPaused', { when: resumeTime(quote.buyingResumesAt) })}</div>
            ) : (
              quote.marketClosed && <div className="tm-note">{t('stock.trade.marketClosed')}</div>
            )}
            </>
          ) : unitPrice != null ? (
            <div className="tm-indic num"><span>{t('stock.trade.rate')}</span><b>{t('stock.trade.rateValue', { symbol: ticker, price: price(unitPrice) })}</b></div>
          ) : null}
        </>
      )}

      {!signedIn ? (
        <div className="tm-signin">
          <div className="s wrap">{t('stock.trade.signInBody')}</div>
          <button className="tm-btn full" onClick={signIn} disabled={signingIn}>{signingIn ? t('stock.trade.waitingPasskey') : t('stock.trade.signIn')}</button>
          {signInError && <div className="err">{signInError}</div>}
        </div>
      ) : solana.data === null ? (
        // No Solana address linked yet: the Stokd app makes one from the same 12 words (and, for Ondo, signs with it).
        <div className="tm-note">{ondo ? t('stock.eq.needAppOndo', { symbol: e.symbol }) : t('stock.xtrade.needApp')}</div>
      ) : (
        <>
          <button className="tm-btn full buy" disabled={closed || paused || !units || !quote || quoting || busy || !solana.data} onClick={buy}>
            {busy ? <><span className="tm-spin" />{t('stock.trade.confirmPasskey')}</> : paused ? t('stock.trade.buyingPausedButton') : label}
          </button>
          {problem && <div className="tm-note bad">{problem}</div>}
        </>
      )}
      <div className="tm-fine center">{ondo ? t('stock.eq.ondoFine') : t('stock.xtrade.fine')}</div>
    </section>
  );
}

/** "Ondo ADBEon on Solana, 1:1 backed", with the chain badge, and how a buy works for this issuer. */
function EquivalentLabel({ e, ticker }: { e: Equivalent; ticker: string }) {
  const t = useT();
  return (
    <div className="tm-eq">
      <div className="tm-eq-h">
        <b>{t('stock.eq.label', { issuer: e.issuerName, symbol: e.symbol })}</b>
      </div>
      <div className="tm-eq-s">{t('stock.eq.labelNote', { issuer: e.issuerName, ticker })}</div>
      <div className="tm-eq-s">{e.signatures === 2 ? t('stock.eq.twoSteps') : t('stock.eq.hours247')}</div>
    </div>
  );
}

/** A placeholder until the server's copy of a just-started order is readable. */
function pendingOrder(requestId: string, e: Equivalent, amountIn: string, stage: EquivalentOrder['stage']): EquivalentOrder {
  const now = new Date().toISOString();
  return {
    requestId, symbol: e.ticker, mint: e.mint, issuer: e.issuer, route: e.route, stage, origin: 'web', status: 'pending', amountIn, amountOut: null,
    baseTx: null, solanaTx: null, bridgeTx: null, returnTx: null, recipient: null, error: null, needsPhone: false, attestationUid: null, createdAt: now, updatedAt: now,
  };
}

/** Where an order stands, with its public proof. The receipt links (workstream E) sit in OrderProof. */
function OrderState({ order: o, e, ticker, solana, onClose }: { order: EquivalentOrder; e: Equivalent; ticker: string; solana: string | null; onClose: () => void }) {
  const t = useT();
  const sym = e.symbol;
  let icon: 'check' | 'bolt' | 'swap' = 'bolt';
  let tone = 'gold';
  let title: string;
  let body: string | null = null;
  if (o.stage == null) {
    // One-step Relay order.
    const ok = o.status === 'success';
    const pending = o.status === 'pending';
    icon = ok ? 'check' : pending ? 'bolt' : 'swap';
    tone = ok ? 'up' : pending ? 'gold' : '';
    title = ok ? t('stock.xtrade.arrived', { symbol: sym }) : pending ? t('stock.xtrade.paid') : t('stock.xtrade.refunded');
    body = pending ? t('stock.xtrade.wait') : t('stock.xtrade.proof');
  } else if (o.stage === 'done') {
    icon = 'check';
    tone = 'up';
    title = t('stock.xtrade.arrived', { symbol: sym });
    body = t('stock.xtrade.proof');
  } else if (o.stage === 'bridging') {
    title = t('stock.eq.stage.bridging');
    body = t('stock.eq.stage.bridgingBody');
  } else if (o.stage === 'awaiting_signature') {
    title = t('stock.eq.stage.awaiting');
    body = t('stock.eq.stage.awaitingBody', { symbol: sym });
  } else if (o.stage === 'swapping') {
    title = t('stock.eq.stage.swapping', { symbol: sym });
    body = t('stock.eq.stage.swappingBody');
  } else if (o.stage === 'returning') {
    icon = 'swap';
    title = t('stock.eq.stage.returning');
  } else if (o.stage === 'returned') {
    icon = 'swap';
    tone = '';
    title = t('stock.eq.stage.returned');
  } else if (o.error?.code === 'unpaid') {
    icon = 'swap';
    tone = '';
    title = t('stock.eq.stage.unpaid');
  } else {
    icon = 'swap';
    tone = '';
    title = t('stock.eq.stage.failed', { symbol: sym });
    body = t('stock.eq.stage.failedBody');
  }
  return (
    <div className="tm-done">
      <div className={`tm-done-ic ${tone}`}><SIcon name={icon} size={26} stroke={2.2} /></div>
      <div className="tm-done-t">{title}</div>
      {body && <div className="tm-done-s">{body}</div>}
      <OrderProof order={o} ticker={ticker} solana={solana} />
      <button className="tm-btn full" onClick={onClose}>{FINAL(o) ? t('stock.trade.again') : t('stock.eq.close')}</button>
    </div>
  );
}

/** The public record of an order: payment on Base, USDC arrival (Ondo), delivery, and Stokd's receipt on Base. */
function OrderProof({ order: o, solana }: { order: EquivalentOrder; ticker: string; solana: string | null }) {
  const t = useT();
  // Delivered (or a one-step Relay order): the receipt block has every link, payment and delivery included.
  if (o.stage === 'done' || o.stage == null) {
    return (
      <ReceiptLinks
        order={{ requestId: o.requestId, baseTx: o.baseTx, solanaTx: o.solanaTx, status: o.status, route: o.route, attestationUid: o.attestationUid, jupiter: o.route === 'ondo' && o.solanaTx ? { signature: o.solanaTx } : null }}
        solana={solana}
        follow
      />
    );
  }
  // An Ondo order on its way: the payment, and the USDC arriving at the person's own Solana address.
  return (
    <>
      {o.baseTx && <a className="tm-link" href={`https://basescan.org/tx/${o.baseTx}`} target="_blank" rel="noreferrer">{t('stock.xtrade.proofPay')} <SIcon name="external" size={13} /></a>}
      {o.bridgeTx && <a className="tm-link" href={`https://solscan.io/tx/${o.bridgeTx}`} target="_blank" rel="noreferrer">{t('stock.eq.proofBridge')} <SIcon name="external" size={13} /></a>}
    </>
  );
}
