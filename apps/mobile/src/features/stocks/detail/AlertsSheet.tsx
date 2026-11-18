import * as Haptics from 'expo-haptics';
import { useLayoutEffect, useMemo, useState } from 'react';
import { useSharedValue } from 'react-native-reanimated';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, Line, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

import { GlassIconButton } from '@/components/GlassIconButton';
import { Icon } from '@/components/Icon';
import { Liquid } from '@/components/Liquid';
import { paletteFor, TickerBadge } from '@/features/home/TickerBadge';
import { ApiError, createAlert, deleteAlert, type PriceAlert } from '@/lib/api';
import { useQuery } from '@/lib/cache';
import { useT } from '@/lib/i18n';
import { queries } from '@/lib/queries';
import { colors, fonts, tracking } from '@/theme';

import { usd } from './fmt';
import { GlassSurface, SHEET_GLASS } from '@/components/Glass';

const DAY = 86_400;

/**
 * Price alert as a tripwire: drag a line up or down the last 30 days of price, and the band between
 * now and the line shows how far it has to travel. Tap the number to type an exact price instead.
 * Everything under the chart is worked out from the real NAV history, nothing is made up.
 */
export function AlertsSheet({
  visible,
  ticker,
  icon,
  address,
  price,
  alerts,
  onChanged,
  onClose,
}: {
  visible: boolean;
  ticker: string;
  icon?: string | null;
  address: string;
  /** Latest NAV per token. */
  price: number | null;
  alerts: PriceAlert[];
  onChanged: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [h, setH] = useState(240);
  const [dragging, setDragging] = useState(false);

  const history = useQuery(visible ? queries.stockChart(address, '1M') : null).data?.points ?? null;
  const palette = paletteFor(ticker);
  const chartW = width - 40;

  // Opening starts from the current price (set while rendering, not in an effect).
  const [wasVisible, setWasVisible] = useState(false);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setText(price != null ? price.toFixed(2) : '');
      setError(null);
    }
  }

  const target = Number(text || '0');
  const valid = Number.isFinite(target) && target > 0;
  const direction: 'above' | 'below' | null = valid && price != null && target !== price ? (target > price ? 'above' : 'below') : null;
  const pct = valid && price ? ((target - price) / price) * 100 : null;
  const tone = direction === 'above' ? colors.up : direction === 'below' ? colors.down : colors.mute;

  // The price scale: the whole month plus room above and below to drag into.
  const scale = useMemo(() => {
    const vals = (history ?? []).map((p) => p.v);
    if (price != null) vals.push(price);
    if (!vals.length) return null;
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    const pad = Math.max((hi - lo) * 0.3, (price ?? hi) * 0.06);
    return { lo: Math.max(lo - pad, 0.01), hi: hi + pad };
  }, [history, price]);

  // The drag handlers are built once, during render, and read these later: shared values, not refs.
  const geo = useSharedValue({ scale, h });
  useLayoutEffect(() => {
    geo.set({ scale, h });
  });
  const lastTick = useSharedValue(0);

  const dragTo = (y: number) => {
    const { scale: s, h: height } = geo.get();
    if (!s) return;
    const v = s.hi - (Math.min(Math.max(y, 0), height) / height) * (s.hi - s.lo);
    const rounded = Math.round(v * 100) / 100;
    // A tick under the finger every half a percent of the scale.
    const bucket = Math.round(((v - s.lo) / (s.hi - s.lo)) * 200);
    if (bucket !== lastTick.get()) {
      lastTick.set(bucket);
      Haptics.selectionAsync();
    }
    setError(null);
    setText(rounded.toFixed(2));
  };

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => {
          setDragging(true);
          dragTo(e.nativeEvent.locationY);
        },
        onPanResponderMove: (e) => dragTo(e.nativeEvent.locationY),
        onPanResponderRelease: () => setDragging(false),
        onPanResponderTerminate: () => setDragging(false),
      }),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const y = (v: number) => (scale ? (1 - (v - scale.lo) / (scale.hi - scale.lo)) * h : h / 2);

  const line = useMemo(() => {
    if (!history || history.length < 2) return null;
    const d = history.map((p, i) => `${i ? 'L' : 'M'}${((i / (history.length - 1)) * chartW).toFixed(1)} ${y(p.v).toFixed(1)}`).join(' ');
    return { d, area: `${d} L${chartW} ${h} L0 ${h} Z` };
  }, [history, chartW, h, scale]); // eslint-disable-line react-hooks/exhaustive-deps

  // What the last month says about this target.
  const facts = useMemo(() => {
    if (!history || history.length < 8) return null;
    const vals = history.map((p) => p.v);
    const byDay = new Map<number, number>();
    for (const p of history) byDay.set(Math.floor(p.t / DAY), p.v);
    const closes = [...byDay.values()];
    const moves = closes.slice(1).map((v, i) => Math.abs(v / closes[i]! - 1) * 100);
    return {
      lo: Math.min(...vals),
      hi: Math.max(...vals),
      typical: moves.length ? moves.reduce((a, b) => a + b, 0) / moves.length : null,
    };
  }, [history]);

  const crossings = useMemo(() => {
    if (!history || !valid) return null;
    let n = 0;
    for (let i = 1; i < history.length; i++) if ((history[i - 1]!.v - target) * (history[i]!.v - target) < 0) n++;
    return n;
  }, [history, target, valid]);

  const set = (v: number) => {
    Haptics.selectionAsync();
    setError(null);
    setText(v.toFixed(2));
  };
  const snaps = [
    facts && { label: t('stocks.alerts.low30'), v: facts.lo },
    price != null && { label: '−5%', v: price * 0.95 },
    price != null && { label: '+5%', v: price * 1.05 },
    price != null && { label: '+10%', v: price * 1.1 },
    facts && { label: t('stocks.alerts.high30'), v: facts.hi },
  ].filter(Boolean) as { label: string; v: number }[];

  const save = async () => {
    if (!direction || busy) return;
    setBusy(true);
    setError(null);
    try {
      await createAlert({ stock: address, direction, target });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onChanged();
      onClose();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('stocks.alerts.saveError'));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    Haptics.selectionAsync();
    await deleteAlert(id).catch(() => {});
    onChanged();
  };

  const waiting = alerts.filter((a) => !a.triggeredAt);
  const word = t(direction === 'above' ? 'stocks.alerts.risesPast' : direction === 'below' ? 'stocks.alerts.fallsBelow' : 'stocks.alerts.reaches');
  const multiple = pct != null && facts?.typical ? Math.abs(pct) / facts.typical : null;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <GlassSurface tint={SHEET_GLASS} style={[styles.sheet, { marginTop: insets.top + 8, paddingBottom: insets.bottom + 12 }]}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('stocks.alerts.close')} onPress={onClose} hitSlop={20} style={styles.grabWrap}>
            <View style={styles.grab} />
          </Pressable>

          <View style={styles.head}>
            <TickerBadge ticker={ticker} size={38} icon={icon} />
            <Text style={styles.title}>{t('stocks.alerts.title')}</Text>
            <View style={{ flex: 1 }} />
            <Text style={styles.now}>{price != null ? t('stocks.alerts.now', { price: usd(price) }) : t('stocks.alerts.noPrice')}</Text>
            <GlassIconButton icon="close" size={36} accessibilityLabel={t('stocks.alerts.close')} onPress={onClose} />
          </View>

          {/* the sentence the alert will say, with the price you type or drag */}
          <Text style={styles.lead}>
            {/* the sentence comes whole from the translation, with the ticker and verb styled where they fall */}
            {t('stocks.alerts.lead')
              .split(/(\{ticker\}|\{word\})/)
              .map((part, i) =>
                part === '{ticker}' ? (
                  <Text key={i} style={styles.leadBold}>
                    {ticker}
                  </Text>
                ) : part === '{word}' ? (
                  <Text key={i} style={{ color: tone, fontFamily: fonts.extrabold }}>
                    {word}
                  </Text>
                ) : (
                  part
                ),
              )}
          </Text>
          <View style={styles.priceRow}>
            <Text style={[styles.dollar, { color: tone }]}>$</Text>
            <TextInput
              value={text}
              onChangeText={(v) => {
                const clean = v.replace(/[^0-9.]/g, '');
                const [w = '', f] = clean.split('.');
                setError(null);
                setText(f !== undefined ? `${w.slice(0, 7)}.${f.slice(0, 2)}` : w.slice(0, 7));
              }}
              keyboardType="decimal-pad"
              selectionColor={colors.goldSoft}
              style={styles.price}
              accessibilityLabel={t('stocks.alerts.targetPrice')}
            />
            {pct != null && direction && (
              <View style={[styles.pctPill, { backgroundColor: direction === 'above' ? 'rgba(47,213,116,0.15)' : 'rgba(255,77,79,0.15)' }]}>
                <Icon name={direction === 'above' ? 'arrowUp' : 'arrowDown'} size={13} color={tone} strokeWidth={2.6} />
                <Text style={[styles.pctText, { color: tone }]}>{Math.abs(pct).toFixed(1)}%</Text>
              </View>
            )}
          </View>

          {/* the ruler: drag anywhere on it to move the tripwire */}
          <View style={styles.chartWrap} onLayout={(e) => setH(Math.max(120, e.nativeEvent.layout.height - 22))}>
            <View {...pan.panHandlers} style={{ width: chartW, height: h }}>
              <Svg width={chartW} height={h} pointerEvents="none">
                <Defs>
                  <LinearGradient id="ruleFill" x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0" stopColor={palette.from} stopOpacity={0.22} />
                    <Stop offset="1" stopColor={palette.from} stopOpacity={0} />
                  </LinearGradient>
                </Defs>
                {scale &&
                  [0.2, 0.4, 0.6, 0.8].map((f) => <Line key={f} x1={0} x2={chartW} y1={h * f} y2={h * f} stroke="rgba(255,255,255,0.05)" strokeWidth={1} />)}
                {line && <Path d={line.area} fill="url(#ruleFill)" />}
                {line && <Path d={line.d} stroke="rgba(237,235,230,0.85)" strokeWidth={1.8} fill="none" strokeLinejoin="round" strokeLinecap="round" />}

                {/* the distance it has to travel */}
                {price != null && valid && (
                  <Rect x={0} width={chartW} y={Math.min(y(price), y(target))} height={Math.abs(y(price) - y(target))} fill={tone} opacity={0.13} />
                )}
                {price != null && <Line x1={0} x2={chartW} y1={y(price)} y2={y(price)} stroke="rgba(255,255,255,0.3)" strokeWidth={1} />}

                {/* alerts already waiting */}
                {waiting.map((a) => (
                  <Line key={a.id} x1={0} x2={chartW} y1={y(a.target)} y2={y(a.target)} stroke={colors.gold} strokeWidth={1} strokeDasharray="2 5" opacity={0.7} />
                ))}
                {valid && <Line x1={0} x2={chartW} y1={y(target)} y2={y(target)} stroke={tone} strokeWidth={2} strokeDasharray="7 5" />}
              </Svg>

              {price != null && (
                <View pointerEvents="none" style={[styles.nowTag, { top: Math.min(Math.max(y(price) - 10, 0), h - 20) }]}>
                  <Text style={styles.nowTagText}>{t('stocks.alerts.nowTag')}</Text>
                </View>
              )}
              {valid && (
                <View pointerEvents="none" style={[styles.knob, { top: Math.min(Math.max(y(target) - 17, 0), h - 34), backgroundColor: tone, transform: [{ scale: dragging ? 1.12 : 1 }] }]}>
                  <View style={styles.grip} />
                  <View style={styles.grip} />
                  <View style={styles.grip} />
                </View>
              )}
              {history === undefined && (
                <View pointerEvents="none" style={styles.loading}>
                  <ActivityIndicator color={colors.mute} />
                </View>
              )}
            </View>
            <Text style={styles.axisHint}>{dragging ? ' ' : t('stocks.alerts.dragHint')}</Text>
          </View>

          {/* snap points drawn from the real range */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.snapScroll} contentContainerStyle={{ gap: 8 }} keyboardShouldPersistTaps="handled">
            {snaps.map((s) => (
              <Liquid key={s.label} onPress={() => set(s.v)} style={styles.snap}>
                <View style={{ alignItems: 'center' }}>
                  <Text style={styles.snapLabel}>{s.label}</Text>
                  <Text style={styles.snapValue}>{usd(s.v)}</Text>
                </View>
              </Liquid>
            ))}
          </ScrollView>

          {/* what the last month says about this target */}
          <View style={styles.insight}>
            <Icon name="chart" size={16} color={colors.goldSoft} />
            <Text style={styles.insightText}>
              {pct == null || !direction
                ? t('stocks.alerts.dragPrompt')
                : multiple != null
                  ? `${t('stocks.alerts.awayTypical', {
                      pct: Math.abs(pct).toFixed(1),
                      multiple: multiple < 1 ? t('stocks.alerts.lessThanOne') : t('stocks.alerts.times', { x: multiple.toFixed(1) }),
                    })} ${
                      crossings === 0
                        ? t('stocks.alerts.untouched')
                        : t(crossings === 1 ? 'stocks.alerts.crossed.one' : 'stocks.alerts.crossed.other', { n: String(crossings) })
                    }`
                  : t('stocks.alerts.away', { pct: Math.abs(pct).toFixed(1) })}
            </Text>
          </View>

          {waiting.length > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.waiting} contentContainerStyle={{ gap: 8 }} keyboardShouldPersistTaps="handled">
              {waiting.map((a) => (
                <Pressable key={a.id} accessibilityLabel={t(a.direction === 'above' ? 'stocks.alerts.deleteAbove' : 'stocks.alerts.deleteBelow', { target: a.target })} onPress={() => remove(a.id)} style={styles.chip}>
                  <Icon name="bell" size={12} color={colors.gold} />
                  <Text style={styles.chipText}>
                    {t(a.direction === 'above' ? 'stocks.alerts.past' : 'stocks.alerts.below', { price: usd(a.target) })}
                  </Text>
                  <Icon name="close" size={10} color={colors.mute} />
                </Pressable>
              ))}
            </ScrollView>
          )}

          {error && <Text style={styles.error}>{error}</Text>}
          <Liquid
            variant="solid"
            gradient={[colors.goldSoft, colors.goldSoft]}
            halo="#D9D0AE"
            haptic="medium"
            disabled={!direction || busy}
            onPress={save}
            style={styles.cta}
          >
            {busy ? (
              <ActivityIndicator color={colors.ink} />
            ) : (
              <View style={styles.ctaRow}>
                <Icon name="bell" size={18} color={colors.ink} strokeWidth={2.2} />
                <Text style={styles.ctaText}>{direction ? t('stocks.alerts.arm', { word, price: usd(target) }) : price == null ? t('stocks.alerts.noPriceYet') : t('stocks.alerts.moveLine')}</Text>
              </View>
            )}
          </Liquid>
        </GlassSurface>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1, paddingHorizontal: 20, borderTopLeftRadius: 32, borderTopRightRadius: 32 },
  grabWrap: { alignSelf: 'center', paddingTop: 10, paddingBottom: 12 },
  grab: { width: 44, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.2)' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { fontFamily: fonts.extrabold, fontSize: 17, letterSpacing: tracking(-1.5, 17), color: colors.fg },
  now: { fontFamily: fonts.semibold, fontSize: 13.5, color: colors.mute },
  x: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },

  lead: { marginTop: 18, fontFamily: fonts.medium, fontSize: 16, color: colors.mute },
  leadBold: { fontFamily: fonts.extrabold, color: colors.fg },
  priceRow: { marginTop: 2, flexDirection: 'row', alignItems: 'center' },
  dollar: { fontFamily: fonts.extrabold, fontSize: 44, letterSpacing: tracking(-4, 44) },
  price: { flex: 1, paddingVertical: 0, fontFamily: fonts.extrabold, fontSize: 52, letterSpacing: tracking(-4.5, 52), color: '#FFFFFF' },
  pctPill: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 30, paddingHorizontal: 11, borderRadius: 15 },
  pctText: { fontFamily: fonts.extrabold, fontSize: 14 },

  chartWrap: { flex: 1, minHeight: 140, marginTop: 10 },
  nowTag: { position: 'absolute', left: 0, height: 20, paddingHorizontal: 8, borderRadius: 6, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.14)' },
  nowTagText: { fontFamily: fonts.bold, fontSize: 11, color: colors.fg },
  knob: { position: 'absolute', right: 0, width: 46, height: 34, borderRadius: 17, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3 },
  grip: { width: 2.5, height: 14, borderRadius: 2, backgroundColor: 'rgba(12,11,10,0.55)' },
  loading: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  axisHint: { marginTop: 6, textAlign: 'center', fontFamily: fonts.medium, fontSize: 12, color: colors.dim },

  snapScroll: { flexGrow: 0, marginTop: 6 },
  snap: { minWidth: 92, height: 50, paddingHorizontal: 14, borderRadius: 18 },
  snapLabel: { fontFamily: fonts.medium, fontSize: 11.5, color: colors.mute },
  snapValue: { marginTop: 1, fontFamily: fonts.bold, fontSize: 14.5, color: colors.fg },

  insight: { marginTop: 12, flexDirection: 'row', gap: 10, padding: 13, borderRadius: 18, backgroundColor: 'rgba(217,208,174,0.07)' },
  insightText: { flex: 1, fontFamily: fonts.medium, fontSize: 13.5, lineHeight: 13.5 * 1.45, color: colors.body },

  waiting: { flexGrow: 0, marginTop: 10 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 30, paddingHorizontal: 12, borderRadius: 15, backgroundColor: 'rgba(184,174,126,0.12)' },
  chipText: { fontFamily: fonts.bold, fontSize: 12.5, color: colors.goldSoft },

  error: { marginTop: 8, textAlign: 'center', fontFamily: fonts.medium, fontSize: 13.5, color: colors.down },
  cta: { marginTop: 12, height: 58, borderRadius: 29 },
  ctaRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  ctaText: { fontFamily: fonts.extrabold, fontSize: 16.5, color: colors.ink },
});
