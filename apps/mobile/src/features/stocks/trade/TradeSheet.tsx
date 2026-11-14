import * as Haptics from 'expo-haptics';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassIconButton } from '@/components/GlassIconButton';
import { Icon } from '@/components/Icon';
import { Liquid } from '@/components/Liquid';
import { paletteFor, TickerBadge } from '@/features/home/TickerBadge';
import { ApiError, fetchSwapCalls, fetchSwapQuote, fetchWallet, type SwapQuote, type TradeSide } from '@/lib/api';
import { isUserCancel, sendBaseCalls } from '@/lib/wallet';
import { colors, fonts, tracking } from '@/theme';

import { usd } from '../detail/fmt';
import { fromUnits, toUnits, tokenAmount, USDC_DECIMALS, venueName } from './units';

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

const BUY_CHIPS = ['10', '25', '50'];
const SELL_CHIPS = [25, 50, 75, 100];
const MIN_BUY_USD = 1;

/** Buy or sell one stock on Base: amount, live quote from the router, then the passkey confirms. */
export function TradeSheet({ visible, side, onClose, stock, usdc, held, onTraded, onAddMoney }: Props) {
  const insets = useSafeAreaInsets();
  const buy = side === 'buy';

  const [text, setText] = useState('');
  const [pct, setPct] = useState(100);
  const [phase, setPhase] = useState<Phase>('edit');
  const [quote, setQuote] = useState<SwapQuote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [result, setResult] = useState<{ amountOut: number; settled: boolean } | null>(null);

  // A fresh sheet each time it opens.
  useEffect(() => {
    if (!visible) return;
    setText('');
    setPct(100);
    setPhase('edit');
    setQuote(null);
    setProblem(null);
    setResult(null);
  }, [visible, side]);

  const amountIn = useMemo(() => (buy ? toUnits(text, USDC_DECIMALS) : (held * BigInt(pct)) / 100n), [buy, text, pct, held]);
  const usable = buy ? amountIn >= BigInt(MIN_BUY_USD) * 10n ** BigInt(USDC_DECIMALS) : amountIn > 0n;
  const short = buy && amountIn > usdc;

  // Price the amount after a short pause, dropping any answer for an amount that has since changed.
  useEffect(() => {
    setQuote(null);
    setProblem(null);
    if (!visible || phase !== 'edit' || !usable || short) {
      setQuoting(false);
      return;
    }
    setQuoting(true);
    const ctl = new AbortController();
    const t = setTimeout(() => {
      fetchSwapQuote(stock.address, side, amountIn.toString(), ctl.signal)
        .then((q) => {
          setQuote(q);
          setQuoting(false);
        })
        .catch((err) => {
          if (ctl.signal.aborted) return;
          setProblem(err instanceof ApiError ? err.message : 'Couldn’t get a price. Check your connection.');
          setQuoting(false);
        });
    }, 350);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [visible, phase, usable, short, amountIn, side, stock.address]);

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
  const inValue = buy ? fromUnits(amountIn, USDC_DECIMALS) : null;

  const submit = async () => {
    setProblem(null);
    setPhase('sending');
    const before = held;
    try {
      const { quote: fresh, calls } = await fetchSwapCalls(stock.address, side, amountIn.toString());
      await sendBaseCalls(calls);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setPhase('waiting');

      // The wallet hands back a call id, not a receipt, so watch the balance that should change.
      const expected = fromUnits(fresh.amountOut, buy ? stock.decimals : USDC_DECIMALS);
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
      setProblem(err instanceof ApiError ? err.message : 'The trade didn’t go through. Nothing was spent.');
    }
  };

  const busy = phase === 'sending' || phase === 'waiting';
  const label = !usable
    ? buy
      ? 'Enter an amount'
      : 'Nothing to sell'
    : short
      ? 'Add money'
      : quoting
        ? 'Getting price…'
        : `${buy ? 'Buy' : 'Sell'} ${stock.symbol}`;
  const canSubmit = usable && !busy && (short || (!!quote && !quoting));

  const palette = paletteFor(stock.symbol.replace(/c$/, ''));
  const money = buy ? [colors.up, colors.up] : [colors.down, colors.down];
  const ink = buy ? colors.ink : '#FFFFFF';

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={busy ? undefined : onClose}>
      <Pressable style={styles.scrim} onPress={busy ? undefined : onClose} />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + 14 }]}>
        <View style={styles.grab} />

        {phase === 'done' && result ? (
          <View style={styles.done}>
            <CheckBurst color={buy ? colors.up : colors.down} />
            <Text style={styles.doneTitle}>
              {result.settled ? (buy ? 'Bought' : 'Sold') : buy ? 'Buying' : 'Selling'} {buy ? `${tokenAmount(result.amountOut)} ${stock.symbol}` : stock.symbol}
            </Text>
            <Text style={styles.doneNote}>
              {result.settled
                ? buy
                  ? 'It’s in your wallet on Base.'
                  : `You received about ${usd(result.amountOut)} in USDC.`
                : 'Submitted on Base. It can take a minute to show up in your wallet.'}
            </Text>
            <Text onPress={() => WebBrowser.openBrowserAsync(`https://basescan.org/token/${stock.address}`)} style={styles.link}>
              View token on Basescan
            </Text>
            <Liquid variant="solid" gradient={[colors.pill, colors.pill]} onPress={onClose} style={styles.cta}>
              <Text style={[styles.ctaText, { color: colors.ink }]}>Done</Text>
            </Liquid>
          </View>
        ) : (
          <>
            <View style={styles.head}>
              <TickerBadge ticker={stock.symbol.replace(/c$/, '')} size={42} icon={stock.icon} />
              <View style={{ flex: 1 }}>
                <Text style={styles.kicker}>{buy ? 'BUY' : 'SELL'} · BASE</Text>
                <Text style={styles.title}>{stock.symbol}</Text>
              </View>
              <GlassIconButton icon="close" size={38} accessibilityLabel="Close" onPress={busy ? () => {} : onClose} />
            </View>

            <View style={styles.amountWrap}>
              <View style={styles.amountRow}>
                {buy && <Text style={styles.cur}>$</Text>}
                <Text style={styles.big} numberOfLines={1} adjustsFontSizeToFit>
                  {buy ? text || '0' : tokenAmount(fromUnits(amountIn, stock.decimals))}
                </Text>
                {!buy && <Text style={styles.cur}> {stock.symbol}</Text>}
              </View>
              <View style={styles.estimate}>
                {quoting ? (
                  <ActivityIndicator size="small" color={colors.mute} />
                ) : (
                  <Icon name={out != null ? 'arrowDown' : 'wallet'} size={14} color={colors.mute} strokeWidth={2.2} />
                )}
                <Text style={styles.estimateText}>
                  {out != null
                    ? buy
                      ? `${tokenAmount(out)} ${stock.symbol}`
                      : `${usd(out)} USDC`
                    : buy
                      ? `Wallet ${usd(fromUnits(usdc, USDC_DECIMALS))}`
                      : `You hold ${tokenAmount(fromUnits(held, stock.decimals))} ${stock.symbol}`}
                </Text>
              </View>
            </View>

            <View style={styles.chips}>
              {buy
                ? [...BUY_CHIPS, 'max'].map((c) => {
                    const on = c !== 'max' && text === c;
                    return (
                      <Liquid
                        key={c}
                        tint={on ? 'rgba(255,255,255,0.22)' : undefined}
                        onPress={() => setText(c === 'max' ? (Math.floor(fromUnits(usdc, USDC_DECIMALS) * 100) / 100).toString() : c)}
                        style={styles.chip}
                        haptic="light"
                      >
                        <Text style={[styles.chipText, on && { color: '#FFFFFF' }]}>{c === 'max' ? 'Max' : `$${c}`}</Text>
                      </Liquid>
                    );
                  })
                : SELL_CHIPS.map((c) => (
                    <Liquid key={c} tint={pct === c ? 'rgba(255,255,255,0.22)' : undefined} onPress={() => setPct(c)} style={styles.chip}>
                      <Text style={[styles.chipText, pct === c && { color: '#FFFFFF' }]}>{c === 100 ? 'Max' : `${c}%`}</Text>
                    </Liquid>
                  ))}
            </View>

            {buy && (
              <View style={styles.pad}>
                {['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'del'].map((k) => (
                  <View key={k} style={styles.keyCell}>
                    <Liquid variant="ghost" haptic="none" squash={0.8} accessibilityLabel={k === 'del' ? 'Delete' : k} onPress={() => press(k)} style={styles.key}>
                      {k === 'del' ? <Icon name="backspace" size={24} color={colors.fg} strokeWidth={1.8} /> : <Text style={styles.keyText}>{k}</Text>}
                    </Liquid>
                  </View>
                ))}
              </View>
            )}

            <View style={styles.review}>
              {quote ? (
                <View style={styles.stats}>
                  <Stat label="Price impact" value={quote.priceImpactPct == null ? '—' : `${Math.abs(quote.priceImpactPct).toFixed(2)}%`} warn={quote.priceImpactPct != null && Math.abs(quote.priceImpactPct) > 2} />
                  <View style={styles.sep} />
                  <Stat label="Slippage" value={`${(quote.slippageBps / 100).toFixed(1)}%`} />
                  <View style={styles.sep} />
                  <Stat label="Route" value={quote.venues.map(venueName).join(' + ') || 'Base'} />
                </View>
              ) : (
                <Text style={[styles.hint, problem != null && { color: colors.down }]}>
                  {problem ??
                    (short
                      ? `You need ${usd(inValue! - fromUnits(usdc, USDC_DECIMALS))} more USDC on Base.`
                      : buy
                        ? `Swaps USDC for ${stock.symbol} on Base · minimum $${MIN_BUY_USD}`
                        : `Swaps your ${stock.symbol} back to USDC on Base`)}
                </Text>
              )}
            </View>

            <Liquid
              variant={canSubmit ? 'solid' : 'glass'}
              gradient={money as [string, string]}
              halo={buy ? '#2FD574' : '#FF4D4F'}
              haptic="medium"
              disabled={!canSubmit && !busy}
              onPress={() => {
                if (busy) return;
                if (short) {
                  onClose();
                  onAddMoney();
                } else submit();
              }}
              style={styles.cta}
            >
              {busy ? (
                <View style={styles.busy}>
                  <ActivityIndicator color={ink} />
                  <Text style={[styles.ctaText, { color: ink }]}>{phase === 'sending' ? 'Confirm with your passkey' : 'Finishing on Base…'}</Text>
                </View>
              ) : (
                <Text style={[styles.ctaText, { color: canSubmit ? ink : colors.mute }]}>{label}</Text>
              )}
            </Liquid>
            <Text style={styles.fine}>Tokenized stock on Base. Not investment advice. Prices can move before the trade lands.</Text>
          </>
        )}
      </View>
    </Modal>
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

function Stat({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={[styles.statValue, warn && { color: colors.down }]} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.62)' },
  sheet: { overflow: 'hidden', paddingHorizontal: 20, paddingTop: 10, backgroundColor: '#0E0E10', borderTopLeftRadius: 36, borderTopRightRadius: 36, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.12)', borderBottomWidth: 0 },
  aura: { position: 'absolute', left: 0, right: 0, top: 0, height: 300 },
  grab: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.25)' },
  head: { marginTop: 16, flexDirection: 'row', alignItems: 'center', gap: 12 },
  kicker: { fontFamily: fonts.bold, fontSize: 11.5, letterSpacing: 1.4, color: colors.mute },
  title: { marginTop: 1, fontFamily: fonts.extrabold, fontSize: 21, letterSpacing: tracking(-2, 21), color: '#FFFFFF' },
  amountWrap: { marginTop: 8, alignItems: 'center' },
  amountRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'center', maxWidth: '100%' },
  cur: { marginTop: 12, fontFamily: fonts.bold, fontSize: 28, color: colors.mute },
  big: { fontFamily: fonts.extrabold, fontSize: 68, lineHeight: 78, letterSpacing: tracking(-5, 68), color: '#FFFFFF' },
  estimate: { marginTop: 2, height: 34, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 14, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.07)' },
  estimateText: { fontFamily: fonts.semibold, fontSize: 14.5, color: colors.fg },
  chips: { marginTop: 14, flexDirection: 'row', gap: 8 },
  chip: { flex: 1, height: 42, borderRadius: 21 },
  chipText: { fontFamily: fonts.bold, fontSize: 14.5, color: colors.mute },
  pad: { marginTop: 4, flexDirection: 'row', flexWrap: 'wrap' },
  keyCell: { width: '33.33%', height: 54, alignItems: 'center', justifyContent: 'center' },
  key: { width: 88, height: 50, borderRadius: 25 },
  keyText: { fontFamily: fonts.bold, fontSize: 28, color: '#FFFFFF' },
  review: { marginTop: 8, minHeight: 58, justifyContent: 'center' },
  stats: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.1)' },
  stat: { flex: 1, alignItems: 'center', gap: 3, paddingHorizontal: 6 },
  statLabel: { fontFamily: fonts.medium, fontSize: 11.5, color: colors.mute },
  statValue: { fontFamily: fonts.extrabold, fontSize: 14.5, color: colors.fg },
  sep: { width: StyleSheet.hairlineWidth, height: 26, backgroundColor: 'rgba(255,255,255,0.14)' },
  hint: { textAlign: 'center', fontFamily: fonts.medium, fontSize: 13.5, lineHeight: 13.5 * 1.4, color: colors.mute },
  cta: { marginTop: 10, height: 60, borderRadius: 30 },
  ctaText: { fontFamily: fonts.extrabold, fontSize: 17.5 },
  busy: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  fine: { marginTop: 10, textAlign: 'center', fontFamily: fonts.medium, fontSize: 11.5, color: colors.dim },
  done: { alignItems: 'center', paddingTop: 30, paddingBottom: 6, gap: 10 },
  burst: { width: 96, height: 96, alignItems: 'center', justifyContent: 'center' },
  wave: { position: 'absolute', width: 76, height: 76, borderRadius: 38, borderWidth: 2 },
  doneIcon: { width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center' },
  doneTitle: { marginTop: 8, fontFamily: fonts.extrabold, fontSize: 28, letterSpacing: tracking(-2.5, 28), color: '#FFFFFF' },
  doneNote: { textAlign: 'center', fontFamily: fonts.medium, fontSize: 15, lineHeight: 15 * 1.4, color: colors.mute },
  link: { fontFamily: fonts.bold, fontSize: 14.5, color: colors.goldSoft },
});
