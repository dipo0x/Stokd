'use client';

import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { encodeFunctionData, formatUnits, type Hex } from 'viem';
import { ApiError, allowanceAbi, api, type AllowanceView, type DexMarket, type StockState, type SwapQuote, type TradeSide } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ensureCanTrade, useTradeGate } from '@/lib/eligibility';
import { TradeBlocked } from '@/components/Residence';
import { useT } from '@/lib/i18n';
import { assertSafeSwapCalls, UnsafeSwapError } from '@/lib/swapGuard';
import { isUserCancel, sendCalls } from '@/lib/wallet';
import { useBuying } from '@/lib/buying';
import { basescan, fromUnits, price, resumeTime, short, tickerOf, toUnits, tokenAmount, usd, USDC_DECIMALS, venueName } from './fmt';
import { useWalletFor } from './hooks';
import { SIcon } from './icons';
import { logoSrc } from '@/lib/logo';

type Phase = 'edit' | 'sending' | 'waiting' | 'done';
type Result = { amountOut: number; settled: boolean; requested?: boolean };

const BUY_CHIPS = [10, 25, 50, 100];
const SELL_CHIPS = [25, 50, 75, 100];
const MIN_BUY_USD = 1;

// ---------------------------------------------------------------- sponsor allowances (mirrors the app's rules)
const nameOf = (u: { handle: string | null; address: string }) => (u.handle ? `@${u.handle}` : short(u.address));
const min = (a: bigint, b: bigint) => (a < b ? a : b);
function toInvestNow(g: AllowanceView) {
  const balance = BigInt(g.balance);
  return BigInt(g.weeklyCap) > 0n ? min(balance, BigInt(g.remainingThisWeek)) : balance;
}
function checkRules(g: AllowanceView, stock: string, amount: bigint): { ok: true } | { ok: false; reason: 'balance' | 'stock' | 'perBuy' | 'weekly' } {
  if (amount > BigInt(g.balance)) return { ok: false, reason: 'balance' };
  if (!g.allowAll && !g.allowed.some((s) => s.address.toLowerCase() === stock.toLowerCase())) return { ok: false, reason: 'stock' };
  if (BigInt(g.perBuyCap) > 0n && amount > BigInt(g.perBuyCap)) return { ok: false, reason: 'perBuy' };
  if (BigInt(g.weeklyCap) > 0n && amount > BigInt(g.remainingThisWeek)) return { ok: false, reason: 'weekly' };
  return { ok: true };
}

type Props = {
  stock: { address: string; symbol: string; decimals: number; icon: string | null };
  market: DexMarket | null | undefined;
  /** Unit price to value a holding: the pool price, else NAV. */
  unitPrice: number | null;
  /** From the stock list: base means a router passed the price check (pool or not). Older servers leave it out. */
  state?: StockState;
};

/** "KyberSwap" / "Velora": the aggregator that found the price. Names, so not translated. */
const routerName = (r: SwapQuote['router']) => (r === 'kyber' ? 'KyberSwap' : 'Velora');

/** Buy or sell on Base from your own wallet: live quote, guarded calls, one passkey approval. */
export function TradePanel({ stock, market, unitPrice, state }: Props) {
  const t = useT();
  const { status, address: me, signIn, signingIn, error: signInError } = useAuth();
  const signedIn = status === 'in' && !!me;
  const qc = useQueryClient();
  const ticker = tickerOf(stock.symbol);
  const wallet = useWalletFor(stock.address, signedIn);
  const allowances = useQuery({ queryKey: ['allowances'], queryFn: api.myAllowances, enabled: signedIn, staleTime: 60_000 });
  const received = (allowances.data?.received ?? []).filter((g) => !g.closed);
  // Not for US persons: asks where they live first, or says trading is closed instead of showing the form.
  const gate = useTradeGate('base');

  const [side, setSide] = useState<TradeSide>('buy');
  const buy = side === 'buy';
  const [text, setText] = useState('');
  const [pct, setPct] = useState<number | null>(null);
  const [payWith, setPayWith] = useState<string>('wallet');
  const [phase, setPhase] = useState<Phase>('edit');
  const [quote, setQuote] = useState<SwapQuote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const buyingNow = useBuying();
  // Buying is paused for every stock at once: don't price an order that can't be placed.
  const closedBuy = side === 'buy' && buyingNow.paused;
  const [problem, setProblem] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [copied, setCopied] = useState(false);

  const usdc = BigInt(wallet.data?.usdc ?? '0');
  const held = BigInt(wallet.data?.stock ?? '0');
  const grant = buy ? received.find((g) => g.grantId === payWith) ?? null : null;
  const sponsorName = grant ? nameOf(grant.sponsor) : '';

  const amountIn = useMemo(() => {
    if (!buy && pct != null) return (held * BigInt(pct)) / 100n;
    try {
      return toUnits(text, buy ? USDC_DECIMALS : stock.decimals);
    } catch {
      return 0n;
    }
  }, [buy, text, pct, held, stock.decimals]);
  const usable = buy ? amountIn >= BigInt(MIN_BUY_USD) * 10n ** BigInt(USDC_DECIMALS) : amountIn > 0n;
  const short_ = buy ? (grant ? amountIn > BigInt(grant.balance) : amountIn > usdc) : amountIn > held;
  const rule = grant && usable && !short_ ? checkRules(grant, stock.address, amountIn) : null;
  const asking = !!grant && !!rule && !rule.ok;
  // Without a state (older server) the pool decides, as before.
  const canTrade = state ? state === 'base' : !!market;
  // A sponsor's allowance buys through Velora only (its contract pins that router), so it is priced there.
  const onlyVelora = !!grant;

  const reset = (s: TradeSide) => {
    setSide(s);
    setText('');
    setPct(null);
    setQuote(null);
    setProblem(null);
    if (s === 'sell') setPayWith('wallet');
  };

  // Price the amount after a short pause; a newer amount cancels the older request.
  useEffect(() => {
    setQuote(null);
    setProblem(null);
    if (closedBuy || !canTrade || phase !== 'edit' || !usable || (signedIn && short_)) {
      setQuoting(false);
      return;
    }
    setQuoting(true);
    const ctl = new AbortController();
    const timer = setTimeout(() => {
      api
        .quote(stock.address, side, amountIn.toString(), ctl.signal, onlyVelora ? 'velora' : undefined)
        .then((q) => {
          setQuote(q);
          setQuoting(false);
        })
        .catch((err) => {
          if (ctl.signal.aborted) return;
          setProblem(err instanceof ApiError ? err.message : t('stock.trade.quoteError'));
          setQuoting(false);
        });
    }, 350);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [closedBuy, canTrade, onlyVelora, phase, usable, short_, signedIn, amountIn, side, stock.address, t]);

  const out = quote ? fromUnits(quote.amountOut, buy ? stock.decimals : USDC_DECIMALS) : null;
  const minOut = quote ? fromUnits(quote.minOut, buy ? stock.decimals : USDC_DECIMALS) : null;
  const inValue = fromUnits(amountIn, buy ? USDC_DECIMALS : stock.decimals);
  const rate = quote && out ? (buy ? inValue / out : out / inValue) : null;
  const heldAmount = fromUnits(held, stock.decimals);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['wallet', stock.address] });
    qc.invalidateQueries({ queryKey: ['balance'] });
    qc.invalidateQueries({ queryKey: ['holders', stock.address] });
  };

  const submit = async () => {
    if (!me) return;
    if (!(await ensureCanTrade('base'))) return;
    setProblem(null);
    setPhase('sending');
    const before = held;
    try {
      let expectedOut: string;
      if (grant) {
        const cfg = await api.config();
        if (!cfg.allowance) throw new Error(t('stock.trade.sponsorOff'));
        if (asking) {
          // Outside the sponsor's rules: park the buy for them. Nothing is swapped until they approve.
          const data = encodeFunctionData({ abi: allowanceAbi, functionName: 'request', args: [BigInt(grant.grantId), stock.address as Hex, amountIn] });
          await sendCalls(me, [{ to: cfg.allowance, data }]);
          setResult({ amountOut: 0, settled: false, requested: true });
          setPhase('done');
          qc.invalidateQueries({ queryKey: ['allowances'] });
          return;
        }
        const swap = await api.allowanceSwap(grant.grantId, stock.address, amountIn.toString());
        const data = encodeFunctionData({ abi: allowanceAbi, functionName: 'buy', args: [BigInt(grant.grantId), stock.address as Hex, amountIn, BigInt(swap.minOut), swap.swapData as Hex, BigInt(swap.salt), BigInt(swap.deadline), swap.signature as Hex] });
        await sendCalls(me, [{ to: cfg.allowance, data }]);
        expectedOut = swap.quote?.amountOut ?? quote?.amountOut ?? '0';
        qc.invalidateQueries({ queryKey: ['allowances'] });
      } else {
        const { quote: fresh, calls } = await api.swap(stock.address, side, amountIn.toString());
        // Never sign what the server hands back without checking it against what was asked for.
        assertSafeSwapCalls({ calls, quote: fresh, side, stock: stock.address, amountIn: amountIn.toString(), taker: me });
        await sendCalls(me, calls);
        expectedOut = fresh.amountOut;
      }
      setPhase('waiting');
      // The wallet returns a call id, not a receipt, so watch the balance that should change.
      const expected = fromUnits(expectedOut, buy ? stock.decimals : USDC_DECIMALS);
      for (let i = 0; i < 20; i++) {
        await new Promise((r) => setTimeout(r, 2500));
        const w = await api.walletFor(stock.address).catch(() => null);
        const now = w?.stock != null ? BigInt(w.stock) : null;
        if (now !== null && now !== before) {
          const delta = fromUnits(now > before ? now - before : before - now, stock.decimals);
          setResult({ amountOut: buy ? delta : expected, settled: true });
          setPhase('done');
          refresh();
          return;
        }
      }
      setResult({ amountOut: expected, settled: false });
      setPhase('done');
      refresh();
    } catch (err) {
      setPhase('edit');
      if (isUserCancel(err)) return;
      setProblem(err instanceof UnsafeSwapError || err instanceof ApiError ? err.message : err instanceof Error ? err.message : t('stock.trade.failed'));
    }
  };

  const busy = phase === 'sending' || phase === 'waiting';
  const ruleNote =
    !rule || rule.ok
      ? null
      : rule.reason === 'stock'
        ? t('stock.trade.ruleStock', { symbol: ticker, name: sponsorName })
        : rule.reason === 'perBuy'
          ? t('stock.trade.rulePerBuy', { amount: usd(fromUnits(grant!.perBuyCap, 6)), name: sponsorName })
          : rule.reason === 'weekly'
            ? t('stock.trade.ruleWeekly', { amount: usd(fromUnits(grant!.remainingThisWeek, 6)), name: sponsorName })
            : null;
  const label = !usable
    ? buy ? t('stock.trade.minBuy', { amount: `$${MIN_BUY_USD}` }) : held === 0n ? t('stock.trade.noneToSell', { symbol: ticker }) : t('stock.trade.enterAmount')
    : short_
      ? grant ? t('stock.trade.allowanceShort', { amount: usd(fromUnits(grant.balance, 6)) }) : buy ? t('stock.trade.notEnoughUsdc') : t('stock.trade.notEnough', { symbol: ticker })
      : asking
        ? t('stock.trade.ask', { name: sponsorName })
        : quoting
          ? t('stock.trade.gettingPrice')
          : grant
            ? t('stock.trade.buyWithSponsor', { symbol: ticker, name: sponsorName })
            : t(buy ? 'stock.trade.buySymbol' : 'stock.trade.sellSymbol', { symbol: ticker });
  // Stokd doesn't take buys over a weekend or US market holiday; the quote says so, and when it opens again.
  const paused = buy && (buyingNow.paused || !!quote?.buyingPaused);
  const canSubmit = usable && !busy && !short_ && !paused && (asking || (!!quote && !quoting));
  const spendable = grant ? toInvestNow(grant) : usdc;

  const copyAddress = async () => {
    if (!me) return;
    try {
      await navigator.clipboard.writeText(me);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {}
  };

  // ------------------------------------------------------------ states without a form
  if (gate.blocked) {
    return (
      <section className="tm-card tm-trade">
        <TradeBlocked reason={gate.blocked} />
      </section>
    );
  }

  // Bought as another issuer's token instead: that buy has its own panel, never a dead Base one.
  if (state === 'equivalent') return null;
  if (state === 'not_issued' || state === 'issued' || (!state && market === null)) {
    const [title, body] =
      state === 'not_issued'
        ? [t('stock.base.notIssued'), t('stock.base.notIssuedBody', { symbol: ticker })]
        : state === 'issued'
          ? [t('stock.base.issued'), t('stock.base.issuedBody', { symbol: ticker })]
          : [t('stock.trade.noMarket'), t('stock.trade.noMarketBody', { symbol: ticker })];
    return (
      <section className="tm-card tm-trade">
        <div className="tm-trade-none">
          <div className="tm-none-ic"><SIcon name="swap" size={20} /></div>
          <div className="t">{title}</div>
          <div className="s wrap">{body}</div>
        </div>
      </section>
    );
  }

  if (phase === 'done' && result) {
    return (
      <section className="tm-card tm-trade">
        <div className="tm-done">
          <div className={`tm-done-ic ${result.requested ? 'gold' : buy ? 'up' : 'down'}`}><SIcon name="check" size={26} stroke={2.4} /></div>
          {result.requested ? (
            <>
              <div className="tm-done-t">{t('stock.trade.sentTo', { name: sponsorName })}</div>
              <div className="tm-done-s">{t('stock.trade.sentBody', { amount: usd(inValue), symbol: ticker })}</div>
            </>
          ) : (
            <>
              <div className="tm-done-t num">
                {buy
                  ? t(result.settled ? 'stock.trade.bought' : 'stock.trade.buying', { amount: tokenAmount(result.amountOut), symbol: ticker })
                  : t(result.settled ? 'stock.trade.sold' : 'stock.trade.selling', { symbol: ticker })}
              </div>
              <div className="tm-done-s">
                {result.settled ? (buy ? t('stock.trade.boughtBody') : t('stock.trade.soldBody', { amount: usd(result.amountOut) })) : t('stock.trade.pendingBody')}
              </div>
            </>
          )}
          <a className="tm-link" href={basescan.token(stock.address)} target="_blank" rel="noreferrer">{t('stock.trade.viewToken')} <SIcon name="external" size={13} /></a>
          <button className="tm-btn full" onClick={() => { setPhase('edit'); setResult(null); reset(side); }}>{t('stock.trade.again')}</button>
        </div>
      </section>
    );
  }

  // ------------------------------------------------------------ the form
  return (
    <section className="tm-card tm-trade">
      <div className="tm-side" role="tablist" aria-label={t('stock.trade.side')}>
        <button role="tab" aria-selected={buy} className={buy ? 'on buy' : ''} disabled={busy} onClick={() => reset('buy')}>{t('stock.trade.buy')}</button>
        <button role="tab" aria-selected={!buy} className={!buy ? 'on sell' : ''} disabled={busy} onClick={() => reset('sell')}>{t('stock.trade.sell')}</button>
      </div>

      <div className="tm-field">
        <div className="tm-field-top">
          <span>{buy ? t('stock.trade.youPay') : t('stock.trade.youSell')}</span>
          {signedIn && (
            <button className="tm-bal num" disabled={busy} onClick={() => (buy ? setText((Math.floor(fromUnits(spendable, 6) * 100) / 100).toString()) : (setPct(100), setText(formatUnits(held, stock.decimals))))}>
              {buy ? (grant ? t('stock.trade.allowance', { amount: usd(fromUnits(toInvestNow(grant), 6)) }) : `${usd(fromUnits(usdc, 6))} USDC`) : `${tokenAmount(heldAmount)} ${ticker}`}
              <b>{t('stock.trade.max')}</b>
            </button>
          )}
        </div>
        <label className={`tm-input big ${short_ && usable && signedIn ? 'bad' : ''}`}>
          {buy && <span className="pre">$</span>}
          <input
            inputMode="decimal"
            placeholder="0"
            value={text}
            disabled={busy}
            aria-label={buy ? t('stock.trade.amountUsd') : t('stock.trade.amountOf', { symbol: ticker })}
            onChange={(e) => {
              const v = e.target.value.replace(/[^0-9.]/g, '');
              const [whole = '', frac] = v.split('.');
              if (whole.length > 9 || (frac !== undefined && frac.length > (buy ? 2 : stock.decimals)) || v.split('.').length > 2) return;
              setPct(null);
              setText(v);
            }}
          />
          <span className="unit">
            {buy ? 'USDC' : (
              <>
                <span className="tm-unit-logo">{stock.icon ? <img src={logoSrc(stock.icon)} alt="" /> : null}</span>
                {ticker}
              </>
            )}
          </span>
        </label>
        <div className="tm-chips">
          {buy
            ? BUY_CHIPS.map((c) => (
                <button key={c} disabled={busy} className={text === String(c) ? 'on' : ''} onClick={() => { setPct(null); setText(String(c)); }}>${c}</button>
              ))
            : SELL_CHIPS.map((c) => (
                <button key={c} disabled={busy || held === 0n} className={pct === c ? 'on' : ''} onClick={() => { setPct(c); setText(formatUnits((held * BigInt(c)) / 100n, stock.decimals)); }}>{c}%</button>
              ))}
        </div>
      </div>

      <div className="tm-recv">
        <span>{t('stock.trade.youReceive')}</span>
        <b className={`num ${quoting ? 'tm-pulse' : ''}`}>
          {out == null ? (quoting ? '…' : '—') : buy ? `${tokenAmount(out)} ${ticker}` : `${usd(out)} USDC`}
        </b>
      </div>

      {buy && signedIn && received.length > 0 && (
        <label className="tm-paywith">
          <span>{t('stock.trade.payWith')}</span>
          <select value={grant ? grant.grantId : 'wallet'} disabled={busy} onChange={(e) => { setPayWith(e.target.value); setQuote(null); }}>
            <option value="wallet">{t('stock.trade.myWallet')}</option>
            {received.map((g) => (
              <option key={g.grantId} value={g.grantId}>{t('stock.trade.allowanceOption', { name: nameOf(g.sponsor), amount: usd(fromUnits(toInvestNow(g), 6)) })}</option>
            ))}
          </select>
        </label>
      )}

      {paused && !quote && <div className="tm-note">{t('stock.trade.buyingPaused', { when: resumeTime(buyingNow.resumesAt) })}</div>}

      {quote ? (
        <>
        <dl className="tm-details">
          <div><dt>{t('stock.trade.rate')}</dt><dd className="num">{rate ? t('stock.trade.rateValue', { symbol: ticker, price: price(rate) }) : '—'}</dd></div>
          <div><dt>{t('stock.trade.impact')}</dt><dd className={`num ${quote?.priceImpactPct != null && Math.abs(quote.priceImpactPct) > 2 ? 'down' : ''}`}>{quote?.priceImpactPct == null ? '—' : `${Math.abs(quote.priceImpactPct).toFixed(2)}%`}</dd></div>
          <div><dt>{t('stock.trade.slippage')}</dt><dd className="num">{quote ? `${(quote.slippageBps / 100).toFixed(1)}%` : '—'}</dd></div>
          <div><dt>{t('stock.trade.minReceived')}</dt><dd className="num">{minOut == null ? '—' : buy ? `${tokenAmount(minOut)} ${ticker}` : usd(minOut)}</dd></div>
          <div><dt>{t('stock.trade.route')}</dt><dd>{quote ? `${quote.venues.map(venueName).join(' + ') || 'Base'} · ${t('stock.trade.via', { router: routerName(quote.router) })}` : '—'}</dd></div>
          <div><dt>{t('stock.trade.fee')}</dt><dd className="num">{quote?.gasUsd == null ? '—' : quote.gasUsd < 0.01 ? '< $0.01' : usd(quote.gasUsd)}</dd></div>
        </dl>
        {paused ? (
          <div className="tm-note">{t('stock.trade.buyingPaused', { when: resumeTime(quote.buyingResumesAt) })}</div>
        ) : (
          quote.marketClosed && <div className="tm-note">{t('stock.trade.marketClosed')}</div>
        )}
        </>
      ) : unitPrice != null ? (
        <div className="tm-indic num"><span>{t('stock.trade.rate')}</span><b>{t('stock.trade.rateValue', { symbol: ticker, price: price(unitPrice) })}</b></div>
      ) : null}

      {!signedIn ? (
        <div className="tm-signin">
          <div className="s wrap">{t('stock.trade.signInBody')}</div>
          <button className="tm-btn full" onClick={signIn} disabled={signingIn}>{signingIn ? t('stock.trade.waitingPasskey') : t('stock.trade.signIn')}</button>
          {signInError && <div className="err">{signInError}</div>}
        </div>
      ) : (
        <>
          <button className={`tm-btn full ${buy ? 'buy' : 'sell'}`} disabled={!canSubmit} onClick={submit}>
            {busy ? <><span className="tm-spin" />{phase === 'sending' ? (asking ? t('stock.trade.sending') : t('stock.trade.confirmPasskey')) : t('stock.trade.finishing')}</> : paused ? t('stock.trade.buyingPausedButton') : label}
          </button>
          {(problem || ruleNote) && <div className={`tm-note ${problem ? 'bad' : ''}`}>{problem ?? ruleNote}</div>}
          {buy && short_ && usable && !grant && me && (
            <div className="tm-deposit">
              <div className="s wrap">{t('stock.trade.needMore', { amount: usd(inValue - fromUnits(usdc, 6)) })}</div>
              <button className="tm-addrbox num" onClick={copyAddress}>{short(me)} <SIcon name={copied ? 'check' : 'copy'} size={13} /></button>
            </div>
          )}
        </>
      )}

      {signedIn && (
        <div className="tm-balances">
          <div className="tm-balances-h"><SIcon name="wallet" size={14} /> {t('stock.trade.yourWallet')}</div>
          <div className="tm-balrow"><span>USDC</span><b className="num">{wallet.data ? usd(fromUnits(usdc, 6)) : '—'}</b></div>
          <div className="tm-balrow">
            <span>{ticker}</span>
            <b className="num">
              {wallet.data ? tokenAmount(heldAmount) : '—'}
              {held > 0n && unitPrice != null && <em> · {usd(heldAmount * unitPrice)}</em>}
            </b>
          </div>
        </div>
      )}
      <div className="tm-fine center">{t('stock.trade.fine')}</div>
    </section>
  );
}
