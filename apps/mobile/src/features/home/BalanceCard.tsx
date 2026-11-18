import * as Haptics from 'expo-haptics';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View, type GestureResponderEvent } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';

import { GlassIconButton } from '@/components/GlassIconButton';
import { Icon } from '@/components/Icon';
import { localMoney } from '@/lib/currency';
import { colors, fonts, tracking } from '@/theme';

import { pctLabel } from './Change';

type Props = {
  /** Total already formatted, split so the cents can be dimmer: "$1,234" and "56". */
  whole: string;
  cents: string;
  /** One grey line under the number: "$20.00 to invest · $0.00 in stocks". */
  subline: string;
  hidden: boolean;
  onToggleHidden: () => void;
  dayChange: number | null;
  dayChangePct: number | null;
  pnl: number | null;
  pnlPct: number | null;
  /** Portfolio value over the last day, oldest first. */
  series: number[];
  /** Indexes in `series` where money came in. */
  marks?: number[];
  onDeposit: () => void;
  onReceive: () => void;
};

const H_FULL = 84;
const H_FLAT = 36;
const MASK = '••••••';
const PAD = 20;
// Room above and below the line so it never touches the chart's edges.
const Y_PAD = 12;

const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${localMoney(Math.abs(n))}`;

/**
 * Net worth, bare on the background like a balance should be: coin, the number, the add-money pill,
 * one grey line under it. Then a quiet 24h line you can scrub and a single line of P&L.
 */
export function BalanceCard({ whole, cents, subline, hidden, onToggleHidden, dayChange, dayChangePct, pnl, pnlPct, series, marks = [], onDeposit, onReceive }: Props) {
  const { width } = useWindowDimensions();
  const w = width - PAD * 2;
  const [at, setAt] = useState<number | null>(null);

  const geo = useMemo(() => {
    if (series.length < 2) return null;
    const lo = Math.min(...series);
    const hi = Math.max(...series);
    const flat = hi === lo;
    const H = flat ? H_FLAT : H_FULL;
    const span = hi - lo || 1;
    const y = (v: number) => (flat ? H / 2 : Y_PAD + (1 - (v - lo) / span) * (H - Y_PAD * 2));
    const pts = series.map((v, i) => [(i / (series.length - 1)) * w, y(v)] as const);
    const line = pts.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)} ${py.toFixed(1)}`).join(' ');
    const area = `${line} L${w} ${H} L0 ${H} Z`;
    const up = series[series.length - 1]! >= series[0]!;
    return { pts, line, area, H, open: y(series[0]!), tone: up ? colors.up : colors.down };
  }, [series, w]);

  const scrub = (e: GestureResponderEvent) => {
    if (!geo) return;
    const i = Math.min(series.length - 1, Math.max(0, Math.round((e.nativeEvent.locationX / w) * (series.length - 1))));
    if (i !== at) Haptics.selectionAsync();
    setAt(i);
  };

  const H = geo?.H ?? H_FLAT;
  const point = at !== null && geo ? geo.pts[at]! : null;
  const shown = at !== null ? series[at]! : null;
  const shownText = shown !== null ? localMoney(shown) : null;

  const dayKnown = dayChange != null || dayChangePct != null;
  const dayUp = (dayChange ?? dayChangePct ?? 0) >= 0;
  const dayTone = !dayKnown ? colors.mute : dayUp ? colors.up : colors.down;
  const pnlKnown = pnl != null || pnlPct != null;

  return (
    <View style={styles.root}>
      <View style={styles.heroRow}>
        <View style={styles.coin}>
          <Icon name="coins" size={22} color={colors.goldSoft} strokeWidth={1.8} />
        </View>
        {hidden ? (
          <Text style={styles.amount}>{MASK}</Text>
        ) : (
          <Text style={styles.amount} numberOfLines={1} adjustsFontSizeToFit accessibilityLabel={`Total ${whole}.${cents}`}>
            {shownText ? shownText.replace(/\.\d+$/, '') : whole}
            <Text style={styles.cents}>.{shownText ? (shownText.match(/\.(\d+)$/)?.[1] ?? cents) : cents}</Text>
          </Text>
        )}
        <View style={styles.heroActions}>
          <GlassIconButton icon="qr" accessibilityLabel="Receive" size={44} strokeWidth={1.8} onPress={onReceive} />
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              onDeposit();
            }}
            style={({ pressed }) => [styles.pill, pressed && { opacity: 0.85, transform: [{ scale: 0.98 }] }]}
          >
            <Text style={styles.pillText}>Add money</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.subRow}>
        <Text style={styles.subline} numberOfLines={1}>
          {hidden ? '•••• to invest' : shownText ? 'Earlier today' : subline}
        </Text>
        <Pressable accessibilityRole="button" accessibilityLabel={hidden ? 'Show balance' : 'Hide balance'} hitSlop={12} onPress={onToggleHidden} style={({ pressed }) => pressed && { opacity: 0.6 }}>
          <Icon name="eye" size={16} color={hidden ? colors.goldSoft : colors.dim} strokeWidth={1.8} />
        </Pressable>
      </View>

      <View
        style={[styles.chart, { height: H }]}
        onStartShouldSetResponder={() => !!geo}
        onMoveShouldSetResponder={() => !!geo}
        onResponderGrant={scrub}
        onResponderMove={scrub}
        onResponderRelease={() => setAt(null)}
        onResponderTerminate={() => setAt(null)}
      >
        <Svg width={w} height={H}>
          <Defs>
            <LinearGradient id="balFill" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={geo?.tone ?? colors.mute} stopOpacity={0.12} />
              <Stop offset="1" stopColor={geo?.tone ?? colors.mute} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          {geo ? (
            <>
              <Line x1={0} y1={geo.open} x2={w} y2={geo.open} stroke="rgba(255,255,255,0.12)" strokeWidth={1} strokeDasharray="3 5" />
              <Path d={geo.area} fill="url(#balFill)" />
              <Path d={geo.line} stroke={geo.tone} strokeWidth={1.8} fill="none" strokeLinecap="round" strokeLinejoin="round" />
              {marks.map((m) => {
                const p = geo.pts[m];
                return p ? <Circle key={m} cx={p[0]} cy={p[1]} r={3} fill={colors.bg} stroke={colors.goldSoft} strokeWidth={1.5} /> : null;
              })}
              {point ? (
                <>
                  <Line x1={point[0]} y1={0} x2={point[0]} y2={H} stroke="rgba(255,255,255,0.25)" strokeWidth={1} />
                  <Circle cx={point[0]} cy={point[1]} r={6} fill={geo.tone} opacity={0.3} />
                  <Circle cx={point[0]} cy={point[1]} r={3} fill="#fff" />
                </>
              ) : (
                <Circle cx={geo.pts[geo.pts.length - 1]![0] - 3} cy={geo.pts[geo.pts.length - 1]![1]} r={3} fill={geo.tone} />
              )}
            </>
          ) : (
            <Line x1={0} y1={H / 2} x2={w} y2={H / 2} stroke="rgba(255,255,255,0.16)" strokeWidth={1.4} strokeDasharray="2 7" strokeLinecap="round" />
          )}
        </Svg>
      </View>

      <View style={styles.perf}>
        {dayKnown || pnlKnown ? (
          <Text style={styles.perfText} numberOfLines={1}>
            <Text style={{ color: dayTone }}>
              {hidden ? '••••' : [dayChange != null ? signed(dayChange) : null, dayChangePct != null ? pctLabel(dayChangePct) : null].filter(Boolean).join(' · ')}
            </Text>
            {' today'}
            {pnlKnown ? (
              <>
                {'   ·   '}
                <Text style={{ color: (pnl ?? pnlPct ?? 0) >= 0 ? colors.up : colors.down }}>
                  {hidden ? '••••' : [pnl != null ? signed(pnl) : null, pnlPct != null ? pctLabel(pnlPct) : null].filter(Boolean).join(' · ')}
                </Text>
                {' all time'}
              </>
            ) : null}
          </Text>
        ) : (
          <Text style={styles.perfText}>{dayKnown ? '' : 'No change today'}</Text>
        )}
        <Text style={styles.range}>24H</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { marginTop: 22 },
  heroRow: { paddingHorizontal: PAD, flexDirection: 'row', alignItems: 'center', gap: 12 },
  coin: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(217,208,174,0.14)' },
  amount: { flex: 1, fontFamily: fonts.extrabold, fontSize: 46, lineHeight: 52, letterSpacing: tracking(-3, 46), color: '#FFFFFF', fontVariant: ['tabular-nums'] },
  cents: { fontFamily: fonts.bold, fontSize: 22, letterSpacing: tracking(-1.5, 22), color: 'rgba(255,255,255,0.38)', fontVariant: ['tabular-nums'] },
  heroActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pill: { height: 44, paddingHorizontal: 18, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.pill },
  pillText: { fontFamily: fonts.bold, fontSize: 15, letterSpacing: tracking(-1, 15), color: colors.ink },

  subRow: { paddingHorizontal: PAD, marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 10 },
  subline: { flex: 1, fontFamily: fonts.medium, fontSize: 15, color: colors.mute, fontVariant: ['tabular-nums'] },

  chart: { marginTop: 14, marginHorizontal: PAD },

  perf: { paddingHorizontal: PAD, marginTop: 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  perfText: { flex: 1, fontFamily: fonts.semibold, fontSize: 13, color: colors.mute, fontVariant: ['tabular-nums'] },
  range: { fontFamily: fonts.bold, fontSize: 10.5, letterSpacing: tracking(8, 10.5), color: colors.dim },
});
