import * as Haptics from 'expo-haptics';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';

import { GlassIconButton } from '@/components/GlassIconButton';
import { Icon } from '@/components/Icon';
import { Liquid } from '@/components/Liquid';
import { OptionSheet } from '@/components/OptionSheet';
import { dollars } from '@/features/home/numbers';
import { TickerBadge } from '@/features/home/TickerBadge';
import { checkRules, nameOf, toInvestNow, useAllowances } from '@/features/sponsor/allowance';
import { ApiError, fetchAllowanceSwap, fetchConfig, fetchSwapCalls, fetchSwapQuote, fetchWallet, resumeTime, type SwapQuote, type TradeSide } from '@/lib/api';
import { buyCall, requestCall } from '@/lib/allowanceChain';
import { ensureCanTrade } from '@/lib/eligibility';
import { t as tr, useT } from '@/lib/i18n';
import { isUserCancel, sendBaseCalls } from '@/lib/wallet';
import { colors, fonts, tracking } from '@/theme';

import { usd } from '../detail/fmt';
import { useBuying } from './useBuying';
import { fromUnits, toUnits, tokenAmount, USDC_DECIMALS, venueName } from './units';
import { GlassChip } from '@/components/Glass';

type Props = {
  visible: boolean;
  side: TradeSide;
  onClose: () => void;
  stock: { address: string; symbol: string; decimals: number; icon?: string | null };
  /** USDC and stock balances in base units. */
  usdc: bigint;
  held: bigint;
  /** Called once a trade lands (or is submitted), so the page can reload balances. */
  onTraded: () => void;
  onAddMoney: () => void;
};

type Phase = 'edit' | 'sending' | 'waiting' | 'done';

const SELL_CHIPS = [25, 50, 75, 100];
const MIN_BUY_USD = 1;

/**
 * Buy or sell one stock on Base. Two cards, what you pay over what you get, a toggle between them to
 * flip the direction, a live quote from the router, then your wallet confirms.
 */
export function TradeSheet({ visible, side: initialSide, onClose, stock, usdc, held, onTraded, onAddMoney }: Props) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const [side, setSide] = useState<TradeSide>(initialSide);
  const buy = side === 'buy';
  const ticker = stock.symbol.replace(/c$/, '');
  const buyingNow = useBuying();

  const [text, setText] = useState('');
  const [pct, setPct] = useState(100);
  /** Where the top card ends, so the swap button sits exactly on the seam between the two cards. */
  const [seam, setSeam] = useState(18 + 150 + 4);
  const [phase, setPhase] = useState<Phase>('edit');
  const [quote, setQuote] = useState<SwapQuote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [result, setResult] = useState<{ amountOut: number; settled: boolean; requested?: boolean } | null>(null);

  // Sponsored squads: someone may have set USDC aside for this wallet to invest. Buys can be paid from it.
  const { received, refresh: refreshAllowances } = useAllowances();
  const [payWith, setPayWith] = useState<'wallet' | string>('wallet');
  const [payOpen, setPayOpen] = useState(false);
  const grant = buy ? received.find((g) => g.grantId === payWith) ?? null : null;
  const sponsorName = grant ? nameOf(grant.sponsor) : '';

  // A fresh sheet each time it opens.
  // Reset while rendering, so the last sheet's state never shows for a frame.
  const openedAs = visible ? initialSide : null;
  const [lastOpenedAs, setLastOpenedAs] = useState<TradeSide | null>(null);
  if (openedAs !== lastOpenedAs) {
    setLastOpenedAs(openedAs);
    if (openedAs) {
      setSide(openedAs);
      setText('');
      setPct(100);
      setPhase('edit');
      setQuote(null);
      setProblem(null);
      setResult(null);
      setPayWith('wallet');
    }
  }

  const flip = () => {
    if (!buy && held === 0n) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setSide((s) => (s === 'buy' ? 'sell' : 'buy'));
    setText('');
    setPct(100);
    setQuote(null);
    setProblem(null);
    // Selling is always from your own wallet.
    setPayWith('wallet');
  };

  const amountIn = useMemo(() => (buy ? toUnits(text, USDC_DECIMALS) : (held * BigInt(pct)) / 100n), [buy, text, pct, held]);
  const usable = buy ? amountIn >= BigInt(MIN_BUY_USD) * 10n ** BigInt(USDC_DECIMALS) : amountIn > 0n;
  // Paying from a grant: "short" means more than the grant holds, and there is no add-money path for that.
  const short = buy && (grant ? amountIn > BigInt(grant.balance) : amountIn > usdc);
  // Inside the sponsor's rules the buy goes through on its own; outside them it becomes a request.
  const rule = grant && usable && !short ? checkRules(grant, stock.address, amountIn) : null;
  const asking = !!grant && !!rule && !rule.ok;

  // Price the amount after a short pause, dropping any answer for an amount that has since changed.
  // Any change to what would be quoted drops the old quote at once (while rendering).
  // Buying is paused for every stock at once: don't price an order that can't be placed.
  const closedBuy = side === 'buy' && buyingNow.paused;
  const wantQuote = visible && phase === 'edit' && usable && !short && !closedBuy;
  // A sponsor's allowance buys through Velora only (its contract pins that router), so it is priced there.
  const onlyVelora = !!grant;
  const quoteFor = `${visible}|${phase}|${usable}|${short}|${amountIn}|${side}|${stock.address}|${onlyVelora}|${closedBuy}`;
  const [quotedFor, setQuotedFor] = useState<string | null>(null);
  if (quoteFor !== quotedFor) {
    setQuotedFor(quoteFor);
    setQuote(null);
    setProblem(null);
    setQuoting(wantQuote);
  }
  useEffect(() => {
    if (!wantQuote) return;
    const ctl = new AbortController();
    const timer = setTimeout(() => {
      fetchSwapQuote(stock.address, side, amountIn.toString(), ctl.signal, onlyVelora ? 'velora' : undefined)
        .then((q) => {
          setQuote(q);
          setQuoting(false);
        })
        .catch((err) => {
          if (ctl.signal.aborted) return;
          setProblem(err instanceof ApiError ? err.message : tr('stocks.trade.quoteError'));
          setQuoting(false);
        });
    }, 350);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [wantQuote, amountIn, side, stock.address, onlyVelora]);

  const press = (key: string) => {
    Haptics.selectionAsync();
    setText((cur) => {
      if (key === 'del') return cur.slice(0, -1);
      if (key === '.') return cur.includes('.') ? cur : (cur || '0') + '.';
      const next = cur === '0' ? key : cur + key;
      const [whole = '', frac] = next.split('.');
      if (whole.length > 7 || (frac !== undefined && frac.length > 2)) return cur;
      return next;
    });
  };

  const out = quote ? fromUnits(quote.amountOut, buy ? stock.decimals : USDC_DECIMALS) : null;
  const inValue = fromUnits(amountIn, buy ? USDC_DECIMALS : stock.decimals);
  // Price per share implied by the quote: USDC in per token out, or USDC out per token in.
  const rate = quote && out ? (buy ? inValue / out : out / inValue) : null;

  const submit = async () => {
    if (!(await ensureCanTrade('base'))) return;
    setProblem(null);
    setPhase('sending');
    const before = held;
    try {
      let expectedOut: string;
      if (grant && asking) {
        // Outside the rules: park the buy for the sponsor. Nothing is swapped until they approve.
        const cfg = await fetchConfig();
        await sendBaseCalls([requestCall(cfg, grant.grantId, stock.address, amountIn)], cfg.squadChainId);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        setResult({ amountOut: 0, settled: false, requested: true });
        setPhase('done');
        refreshAllowances();
        return;
      } else if (grant) {
        // Inside the rules: the grant pays, the stock lands in this wallet.
        const [cfg, swap] = await Promise.all([fetchConfig(), fetchAllowanceSwap(grant.grantId, stock.address, amountIn.toString())]);
        await sendBaseCalls([buyCall(cfg, grant.grantId, stock.address, amountIn, swap)], cfg.squadChainId);
        expectedOut = swap.quote?.amountOut ?? quote?.amountOut ?? '0';
        refreshAllowances();
      } else {
        const { quote: fresh, calls } = await fetchSwapCalls(stock.address, side, amountIn.toString());
        await sendBaseCalls(calls);
        expectedOut = fresh.amountOut;
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setPhase('waiting');

      // The wallet hands back a call id, not a receipt, so watch the balance that should change.
      const expected = fromUnits(expectedOut, buy ? stock.decimals : USDC_DECIMALS);
      for (let i = 0; i < 20; i++) {
        await new Promise((r) => setTimeout(r, 2500));
        const w = await fetchWallet(stock.address).catch(() => null);
        const now = w?.stock != null ? BigInt(w.stock) : null;
        if (now !== null && now !== before) {
          const delta = Math.abs(fromUnits(now > before ? now - before : before - now, stock.decimals));
          setResult({ amountOut: buy ? delta : expected, settled: true });
          setPhase('done');
          onTraded();
          return;
        }
      }
      setResult({ amountOut: expected, settled: false });
      setPhase('done');
      onTraded();
    } catch (err) {
      setPhase('edit');
      if (isUserCancel(err)) return;
      setProblem(err instanceof ApiError ? err.message : tr('stocks.trade.failed'));
    }
  };

  const busy = phase === 'sending' || phase === 'waiting';
  const label = !usable
    ? buy
      ? t('stocks.trade.enterAmount')
      : t('stocks.trade.nothingToSell')
    : short
      ? grant
        ? t('stocks.trade.onlyInAllowance', { amount: dollars(grant.balance) })
        : t('stocks.trade.addMoney')
      : asking
        ? t('stocks.trade.ask', { name: sponsorName })
        : quoting
          ? t('stocks.trade.gettingPrice')
          : grant
            ? t('stocks.trade.buyWith', { ticker, name: sponsorName })
            : t(buy ? 'stocks.trade.buyTicker' : 'stocks.trade.sellTicker', { ticker });
  // Stokd doesn't take buys over a weekend or US market holiday; the quote says so, and when it opens again.
  // Adding money still works while it's paused.
  const paused = buy && !short && (buyingNow.paused || !!quote?.buyingPaused);
  const canSubmit = usable && !busy && !paused && (asking ? !short : short ? !grant : !!quote && !quoting);
  const tone = buy ? colors.up : colors.down;

  // Spendable USDC for the chosen source: your wallet, or what the grant lets you invest right now.
  const spendable = grant ? toInvestNow(grant) : usdc;
  const setMax = () => {
    Haptics.selectionAsync();
    if (buy) setText((Math.floor(fromUnits(spendable, USDC_DECIMALS) * 100) / 100).toString());
    else setPct(100);
  };
  const setHalf = () => {
    Haptics.selectionAsync();
    if (buy) setText((Math.floor(fromUnits(spendable, USDC_DECIMALS) * 50) / 100).toString());
    else setPct(50);
  };
  const payOptions = [
    { id: 'wallet', label: t('stocks.trade.myWallet') },
    ...received.map((g) => ({ id: g.grantId, label: t('stocks.trade.allowanceOption', { name: nameOf(g.sponsor), amount: dollars(toInvestNow(g)) }) })),
  ];
  const ruleNote =
    !rule || rule.ok
      ? null
      : rule.reason === 'stock'
        ? t('stocks.trade.rule.stock', { ticker, name: sponsorName })
        : rule.reason === 'perBuy'
          ? t('stocks.trade.rule.perBuy', { amount: dollars(grant!.perBuyCap), name: sponsorName })
          : rule.reason === 'weekly'
            ? t('stocks.trade.rule.weekly', { amount: dollars(grant!.remainingThisWeek), name: sponsorName })
            : null;

  const usdcPill = (
    <View style={styles.tokenPill}>
      <View style={styles.usdcDot}>
        <Icon name="dollar" size={14} color={colors.ink} strokeWidth={2.4} />
      </View>
      <Text style={styles.tokenText}>USDC</Text>
    </View>
  );
  const stockPill = (
    <View style={styles.tokenPill}>
      <TickerBadge ticker={ticker} size={26} icon={stock.icon} />
      <Text style={styles.tokenText}>{ticker}</Text>
    </View>
  );

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={busy ? undefined : onClose}>
      <View style={[styles.sheet, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 10 }]}>
        <View pointerEvents="none" style={[styles.aura, { backgroundImage: `radial-gradient(70% 55% at 50% 0%, ${tone}26, ${tone}00 80%)` }]} />

        {phase === 'done' && result?.requested && grant ? (
          <View style={styles.done}>
            <CheckBurst color={colors.goldSoft} />
            <Text style={styles.doneTitle}>{t('stocks.trade.sentTo', { name: sponsorName })}</Text>
            <Text style={styles.doneNote}>
              {t('stocks.trade.waitingApproval', { amount: dollars(amountIn), ticker })}
            </Text>
            <Text
              onPress={() => {
                onClose();
                router.push({ pathname: '/sponsor/[grantId]', params: { grantId: grant.grantId } });
              }}
              style={styles.link}
            >
              {t('stocks.trade.viewGrant')}
            </Text>
            <Pressable accessibilityRole="button" onPress={onClose} style={({ pressed }) => [styles.cta, pressed && { opacity: 0.85 }]}>
              <Text style={styles.ctaText}>{t('stocks.trade.done')}</Text>
            </Pressable>
          </View>
        ) : phase === 'done' && result ? (
          <View style={styles.done}>
            <CheckBurst color={tone} />
            <Text style={styles.doneTitle}>
              {buy
                ? t(result.settled ? 'stocks.trade.bought' : 'stocks.trade.buying', { amount: tokenAmount(result.amountOut), ticker })
                : t(result.settled ? 'stocks.trade.sold' : 'stocks.trade.selling', { ticker })}
            </Text>
            <Text style={styles.doneNote}>
              {result.settled
                ? buy
                  ? t('stocks.trade.inWallet')
                  : t('stocks.trade.received', { amount: usd(result.amountOut) })
                : t('stocks.trade.submitted')}
            </Text>
            <Text onPress={() => WebBrowser.openBrowserAsync(`https://basescan.org/token/${stock.address}`)} style={styles.link}>
              {t('stocks.trade.basescan')}
            </Text>
            <Pressable accessibilityRole="button" onPress={onClose} style={({ pressed }) => [styles.cta, pressed && { opacity: 0.85 }]}>
              <Text style={styles.ctaText}>{t('stocks.trade.done')}</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <View style={styles.head}>
              <GlassIconButton icon="close" size={42} accessibilityLabel={t('stocks.trade.close')} onPress={busy ? () => {} : onClose} />
              <Text style={styles.title}>{buy ? t('stocks.trade.buy') : t('stocks.trade.sell')}</Text>
              <View style={{ width: 42 }} />
            </View>

            <ScrollView bounces={false} showsVerticalScrollIndicator={false} contentContainerStyle={styles.body}>
              {/* You pay */}
              <View
                style={[styles.card, styles.cardAbove]}
                onLayout={(e) => {
                  const { y, height } = e.nativeEvent.layout;
                  setSeam(y + height + 4);
                }}
              >
                <View style={styles.cardTop}>
                  {buy ? usdcPill : stockPill}
                  <View style={styles.cardChips}>
                    {buy ? (
                      <>
                        <Chip label={t('stocks.trade.half')} onPress={setHalf} />
                        <Chip label={t('stocks.trade.max')} onPress={setMax} />
                      </>
                    ) : (
                      SELL_CHIPS.map((c) => <Chip key={c} label={c === 100 ? t('stocks.trade.max') : `${c}%`} on={pct === c} onPress={() => { Haptics.selectionAsync(); setPct(c); }} />)
                    )}
                  </View>
                </View>
                <Text style={styles.big} numberOfLines={1} adjustsFontSizeToFit>
                  {buy ? (text ? `$${text}` : '$0') : tokenAmount(inValue)}
                </Text>
                <Text style={[styles.balance, short && { color: colors.down }]}>
                  {grant
                    ? t('stocks.trade.allowance', { balance: dollars(grant.balance), left: dollars(toInvestNow(grant)) })
                    : t('stocks.trade.balance', {
                        amount: buy ? `${usd(fromUnits(usdc, USDC_DECIMALS))} USDC` : `${tokenAmount(fromUnits(held, stock.decimals))} ${ticker}`,
                      })}
                </Text>
              </View>

              {/* You get */}
              <View style={[styles.card, styles.cardBelow]}>
                <View style={styles.cardTop}>
                  {buy ? stockPill : usdcPill}
                  {quoting && <ActivityIndicator size="small" color={colors.mute} />}
                </View>
                <Text style={[styles.big, out == null && { color: colors.dim }]} numberOfLines={1} adjustsFontSizeToFit>
                  {out == null ? '0' : buy ? tokenAmount(out) : usd(out)}
                </Text>
                <Text style={styles.balance}>
                  {t('stocks.trade.balance', {
                    amount: buy ? `${tokenAmount(fromUnits(held, stock.decimals))} ${ticker}` : `${usd(fromUnits(usdc, USDC_DECIMALS))} USDC`,
                  })}
                </Text>
              </View>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={buy ? t('stocks.trade.switchToSell') : t('stocks.trade.switchToBuy')}
                disabled={busy || (buy && held === 0n)}
                onPress={flip}
                // Solid at all times, so the cards never show through it; off just goes quiet.
                style={({ pressed }) => [styles.flip, { top: seam - 29 }, buy && held === 0n && styles.flipOff, pressed && { transform: [{ scale: 0.94 }] }]}
              >
                <Icon name="swap" size={20} color={buy && held === 0n ? colors.mute : colors.ink} strokeWidth={2.3} />
              </Pressable>

              <Pressable
                accessibilityRole="button"
                disabled={!canSubmit && !busy}
                onPress={() => {
                  if (busy) return;
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                  if (short) {
                    if (grant) return;
                    onClose();
                    onAddMoney();
                  } else submit();
                }}
                style={({ pressed }) => [styles.cta, !canSubmit && !busy && { opacity: 0.45 }, pressed && { opacity: 0.85 }]}
              >
                {busy ? (
                  <View style={styles.busy}>
                    <ActivityIndicator color={colors.ink} />
                    <Text style={styles.ctaText}>{phase === 'sending' ? (asking ? t('stocks.trade.sending') : t('stocks.trade.confirming')) : t('stocks.trade.finishing')}</Text>
                  </View>
                ) : (
                  <Text style={styles.ctaText}>{paused ? t('stocks.trade.buyingPausedButton') : label}</Text>
                )}
              </Pressable>

              <View style={styles.details}>
                {quote ? (
                  <>
                    <Detail k={t('stocks.trade.rate')} v={rate ? `1 ${ticker} = ${usd(rate)}` : '—'} />
                    <Detail k={t('stocks.trade.priceImpact')} v={quote.priceImpactPct == null ? '—' : `${Math.abs(quote.priceImpactPct).toFixed(2)}%`} warn={quote.priceImpactPct != null && Math.abs(quote.priceImpactPct) > 2} />
                    <Detail k={t('stocks.trade.maxSlippage')} v={`${(quote.slippageBps / 100).toFixed(1)}%`} />
                    <Detail k={t('stocks.trade.route')} v={routeLabel(quote, t('stocks.trade.via', { router: routerName(quote.router) }))} last={!ruleNote} />
                    {ruleNote && <Text style={styles.hint}>{ruleNote}</Text>}
                    {paused ? (
                      <Text style={styles.hint}>{t('stocks.trade.buyingPaused', { when: resumeTime(quote.buyingResumesAt) })}</Text>
                    ) : (
                      quote.marketClosed && <Text style={styles.hint}>{t('stocks.trade.marketClosed')}</Text>
                    )}
                  </>
                ) : (
                  <Text style={[styles.hint, problem != null && { color: colors.down }]}>
                    {problem ??
                      (paused
                        ? t('stocks.trade.buyingPaused', { when: resumeTime(buyingNow.resumesAt) })
                        : short
                        ? grant
                          ? t('stocks.trade.topUp', { name: sponsorName, amount: dollars(grant.balance) })
                          : t('stocks.trade.needMore', { amount: usd(inValue - fromUnits(usdc, USDC_DECIMALS)) })
                        : ruleNote ??
                          (grant
                            ? t('stocks.trade.grantNote', { name: sponsorName, ticker, min: `$${MIN_BUY_USD}` })
                            : buy
                              ? t('stocks.trade.buyNote', { ticker, min: `$${MIN_BUY_USD}` })
                              : t('stocks.trade.sellNote', { ticker })))}
                  </Text>
                )}
              </View>

              {buy && received.length > 0 && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('stocks.trade.payWith')}
                  disabled={busy}
                  onPress={() => {
                    Haptics.selectionAsync();
                    setPayOpen(true);
                  }}
                  style={({ pressed }) => [styles.payWith, pressed && { opacity: 0.75 }]}
                >
                  <Text style={styles.payKey}>{t('stocks.trade.payWith')}</Text>
                  <Text style={styles.payVal} numberOfLines={1}>
                    {grant ? t('stocks.trade.allowanceOption', { name: sponsorName, amount: dollars(toInvestNow(grant)) }) : t('stocks.trade.myWallet')}
                  </Text>
                  <Icon name="chevronDown" size={16} color={colors.mute} strokeWidth={2.2} />
                </Pressable>
              )}

              {buy && (
                <View style={styles.pad}>
                  {['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'del'].map((k) => (
                    <View key={k} style={styles.keyCell}>
                      <Liquid variant="ghost" haptic="none" squash={0.8} accessibilityLabel={k === 'del' ? t('stocks.trade.delete') : k} onPress={() => press(k)} style={styles.key}>
                        {k === 'del' ? <Icon name="backspace" size={22} color={colors.fg} strokeWidth={1.8} /> : <Text style={styles.keyText}>{k}</Text>}
                      </Liquid>
                    </View>
                  ))}
                </View>
              )}

              <Text style={styles.fine}>{t('stocks.trade.fine')}</Text>
            </ScrollView>
          </>
        )}
      </View>

      <OptionSheet
        visible={payOpen}
        title={t('stocks.trade.payWith')}
        options={payOptions}
        selected={grant ? grant.grantId : 'wallet'}
        onSelect={(id) => {
          setPayWith(id);
          setQuote(null);
          setProblem(null);
        }}
        onClose={() => setPayOpen(false)}
      />
    </Modal>
  );
}

function Chip({ label, on, onPress }: { label: string; on?: boolean; onPress: () => void }) {
  return <GlassChip label={label} selected={on} onPress={onPress} height={30} textStyle={{ fontSize: 12.5 }} />;
}

/** "KyberSwap" / "Velora": the aggregator that found the price. Names, so not translated. */
const routerName = (r: SwapQuote['router']) => (r === 'kyber' ? 'KyberSwap' : 'Velora');
/** "Fermi · via KyberSwap": the venues the swap goes through, then the router that fills it. */
const routeLabel = (q: SwapQuote, via: string) => `${q.venues.map(venueName).join(' + ') || 'Base'} · ${via}`;

function Detail({ k, v, warn, last }: { k: string; v: string; warn?: boolean; last?: boolean }) {
  return (
    <View style={[styles.detail, !last && styles.detailRule]}>
      <Text style={styles.detailKey}>{k}</Text>
      <Text style={[styles.detailVal, warn && { color: colors.down }]} numberOfLines={1}>
        {v}
      </Text>
    </View>
  );
}

/** A check that pops in with a ring that rushes outward once. */
function CheckBurst({ color }: { color: string }) {
  const pop = useSharedValue(0);
  const ring = useSharedValue(0);
  useEffect(() => {
    pop.value = withSpring(1, { damping: 8, stiffness: 160, mass: 0.7 });
    ring.value = withDelay(80, withTiming(1, { duration: 700 }));
  }, [pop, ring]);
  const disc = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }] }));
  const wave = useAnimatedStyle(() => ({ opacity: 0.5 * (1 - ring.value), transform: [{ scale: 1 + ring.value * 0.9 }] }));
  return (
    <View style={styles.burst}>
      <Animated.View style={[styles.wave, { borderColor: color }, wave]} />
      <Animated.View style={[styles.doneIcon, { backgroundColor: color }, disc]}>
        <Icon name="check" size={36} color="#0C0B0A" strokeWidth={2.6} />
      </Animated.View>
    </View>
  );
}

const GLASS = 'rgba(255,255,255,0.06)';
const EDGE = 'rgba(255,255,255,0.08)';

const styles = StyleSheet.create({
  sheet: { flex: 1, backgroundColor: colors.bg },
  aura: { position: 'absolute', left: 0, right: 0, top: 0, height: 360 },
  head: { paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontFamily: fonts.bold, fontSize: 17, letterSpacing: tracking(-1.5, 17), color: colors.fg },
  body: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 8 },

  card: { borderRadius: 26, padding: 16, minHeight: 150, backgroundColor: GLASS, borderWidth: StyleSheet.hairlineWidth, borderColor: EDGE },
  // Room under the balance line for the half of the swap button that overlaps this card.
  cardAbove: { paddingBottom: 32 },
  cardBelow: { marginTop: 8 },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 36 },
  tokenPill: { height: 36, paddingLeft: 5, paddingRight: 12, borderRadius: 18, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(255,255,255,0.08)' },
  usdcDot: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.goldSoft },
  tokenText: { fontFamily: fonts.bold, fontSize: 14.5, color: colors.fg },
  cardChips: { flexDirection: 'row', gap: 6 },
  big: { marginTop: 10, textAlign: 'center', fontFamily: fonts.extrabold, fontSize: 44, lineHeight: 50, letterSpacing: tracking(-3, 44), color: '#FFFFFF', fontVariant: ['tabular-nums'] },
  balance: { marginTop: 2, textAlign: 'center', fontFamily: fonts.medium, fontSize: 13, color: colors.mute, fontVariant: ['tabular-nums'] },

  // Sits on the seam between the two cards.
  // A ring in the page colour cuts the button cleanly out of the two cards it sits between.
  flip: { position: 'absolute', alignSelf: 'center', width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.goldSoft, borderWidth: 5, borderColor: colors.bg },
  flipOff: { backgroundColor: '#2A2826' },

  cta: { marginTop: 14, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.pill },
  ctaText: { fontFamily: fonts.bold, fontSize: 16, letterSpacing: tracking(-0.5, 16), color: colors.ink },
  busy: { flexDirection: 'row', alignItems: 'center', gap: 10 },

  details: { marginTop: 12, borderRadius: 20, paddingHorizontal: 16, backgroundColor: GLASS, borderWidth: StyleSheet.hairlineWidth, borderColor: EDGE },
  detail: { height: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  detailRule: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.07)' },
  detailKey: { fontFamily: fonts.medium, fontSize: 13.5, color: colors.mute },
  detailVal: { flexShrink: 1, fontFamily: fonts.semibold, fontSize: 13.5, color: colors.fg, fontVariant: ['tabular-nums'] },
  hint: { paddingVertical: 14, textAlign: 'center', fontFamily: fonts.medium, fontSize: 12.5, lineHeight: 12.5 * 1.4, color: colors.mute },

  payWith: { marginTop: 12, height: 46, paddingHorizontal: 16, borderRadius: 23, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: GLASS, borderWidth: StyleSheet.hairlineWidth, borderColor: EDGE },
  payKey: { fontFamily: fonts.medium, fontSize: 13.5, color: colors.mute },
  payVal: { flex: 1, textAlign: 'right', fontFamily: fonts.semibold, fontSize: 13.5, color: colors.fg, fontVariant: ['tabular-nums'] },

  pad: { marginTop: 8, flexDirection: 'row', flexWrap: 'wrap' },
  keyCell: { width: '33.33%', height: 52, alignItems: 'center', justifyContent: 'center' },
  key: { width: 96, height: 46, borderRadius: 23 },
  keyText: { fontFamily: fonts.extrabold, fontSize: 24, letterSpacing: 1, color: '#FFFFFF' },
  fine: { marginTop: 8, textAlign: 'center', fontFamily: fonts.medium, fontSize: 11.5, color: colors.dim },

  done: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 20, paddingBottom: 6, gap: 10 },
  burst: { width: 96, height: 96, alignItems: 'center', justifyContent: 'center' },
  wave: { position: 'absolute', width: 76, height: 76, borderRadius: 38, borderWidth: 2 },
  doneIcon: { width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center' },
  doneTitle: { marginTop: 8, fontFamily: fonts.extrabold, fontSize: 28, letterSpacing: tracking(-2.5, 28), color: '#FFFFFF' },
  doneNote: { textAlign: 'center', fontFamily: fonts.medium, fontSize: 15, lineHeight: 15 * 1.4, color: colors.mute },
  link: { fontFamily: fonts.bold, fontSize: 14.5, color: colors.goldSoft },
});
