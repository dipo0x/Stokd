import * as Haptics from 'expo-haptics';
import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View, type GestureResponderEvent } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';

import { Icon, type IconName } from '@/components/Icon';
import { localMoney } from '@/lib/currency';
import { colors, fonts, tracking } from '@/theme';

import { pctLabel } from './Change';

type Props = {
  /** Total already formatted, split so the cents can be dimmer: "$1,234" and "56". */
  whole: string;
  cents: string;
  hidden: boolean;
  onToggleHidden: () => void;
  dayChange: number | null;
  dayChangePct: number | null;
  pnl: number | null;
  pnlPct: number | null;
  /** Portfolio value over the last day, oldest first. */
  series: number[];
  onDeposit: () => void;
  onReceive: () => void;
  onMore: () => void;
  footer?: ReactNode;
};

const H = 120;
const MASK = '••••••';
const PAD = 18;

/**
 * Net worth: the total with a hide toggle, a 24h chart you can scrub (filled in the trend's colour,
 * dashed line at where the day started), today's move and all-time P&L as two tiles, then the money
 * actions as icon tiles.
 */
export function BalanceCard({ whole, cents, hidden, onToggleHidden, dayChange, dayChangePct, pnl, pnlPct, series, onDeposit, onReceive, onMore, footer }: Props) {
  const { width } = useWindowDimensions();
  // The chart runs to the card's edges; text keeps the padding.
  const w = width - 40;
  const [at, setAt] = useState<number | null>(null);

  const geo = useMemo(() => {
    if (series.length < 2) return null;
    const lo = Math.min(...series);
    const hi = Math.max(...series);
    const span = hi - lo || 1;
    const y = (v: number) => 10 + (1 - (v - lo) / span) * (H - 20);
    const pts = series.map((v, i) => [(i / (series.length - 1)) * w, y(v)] as const);
    const line = pts.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)} ${py.toFixed(1)}`).join(' ');
    const area = `${line} L${w} ${H} L0 ${H} Z`;
    const up = series[series.length - 1]! >= series[0]!;
    return { pts, line, area, open: y(series[0]!), tone: up ? colors.up : colors.down };
  }, [series, w]);

  const scrub = (e: GestureResponderEvent) => {
    if (!geo) return;
    const i = Math.min(series.length - 1, Math.max(0, Math.round((e.nativeEvent.locationX / w) * (series.length - 1))));
    if (i !== at) Haptics.selectionAsync();
    setAt(i);
  };

  const point = at !== null && geo ? geo.pts[at]! : null;
  const shown = at !== null ? series[at]! : null;

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <View style={styles.labelRow}>
          <View style={styles.liveDot} />
          <Text style={styles.label}>Net worth</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={hidden ? 'Show balance' : 'Hide balance'}
          hitSlop={10}
          onPress={onToggleHidden}
          style={({ pressed }) => [styles.eyeBtn, pressed && { opacity: 0.6 }]}
        >
          <Icon name="eye" size={16} color={hidden ? colors.mute : colors.goldSoft} strokeWidth={1.9} />
        </Pressable>
      </View>

      <View style={styles.amountRow}>
        {hidden ? (
          <Text style={styles.amount}>{MASK}</Text>
        ) : (
          <Text style={styles.amount} accessibilityLabel={`Total ${whole}.${cents}`}>
            {whole}
            <Text style={styles.cents}>.{cents}</Text>
          </Text>
        )}
        {shown !== null && !hidden && <Text style={styles.scrubValue}>{localMoney(shown)}</Text>}
      </View>

      <View
        style={styles.chart}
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
              <Stop offset="0" stopColor={geo?.tone ?? colors.mute} stopOpacity={0.32} />
              <Stop offset="1" stopColor={geo?.tone ?? colors.mute} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          {geo ? (
            <>
              <Line x1={0} y1={geo.open} x2={w} y2={geo.open} stroke="rgba(255,255,255,0.22)" strokeWidth={1} strokeDasharray="3 5" />
              <Path d={geo.area} fill="url(#balFill)" />
              <Path d={geo.line} stroke={geo.tone} strokeWidth={2.2} fill="none" strokeLinecap="round" strokeLinejoin="round" />
              {point ? (
                <>
                  <Line x1={point[0]} y1={0} x2={point[0]} y2={H} stroke="rgba(255,255,255,0.35)" strokeWidth={1} />
                  <Circle cx={point[0]} cy={point[1]} r={7} fill={geo.tone} opacity={0.3} />
                  <Circle cx={point[0]} cy={point[1]} r={3.5} fill="#fff" />
                </>
              ) : (
                <Circle cx={geo.pts[geo.pts.length - 1]![0] - 3} cy={geo.pts[geo.pts.length - 1]![1]} r={3.5} fill={geo.tone} />
              )}
            </>
          ) : (
            <Line x1={PAD} y1={H / 2} x2={w - PAD} y2={H / 2} stroke="rgba(255,255,255,0.25)" strokeWidth={1.6} strokeDasharray="2 7" strokeLinecap="round" />
          )}
        </Svg>
        <View style={styles.rangeBadge} pointerEvents="none">
          <Text style={styles.rangeText}>24H</Text>
        </View>
      </View>

      <View style={styles.tiles}>
        <StatTile label="Today" amount={dayChange} pct={dayChangePct} hidden={hidden} />
        <StatTile label="All-time P&L" amount={pnl} pct={pnlPct} hidden={hidden} />
      </View>

      {footer ? <View style={styles.footer}>{footer}</View> : null}

      <View style={styles.actions}>
        <Action icon="download" label="Add money" onPress={onDeposit} />
        <Action icon="qr" label="Receive" onPress={onReceive} />
        <Action icon="pie" label="Portfolio" onPress={onMore} />
      </View>
    </View>
  );
}

function StatTile({ label, amount, pct, hidden }: { label: string; amount: number | null; pct: number | null; hidden: boolean }) {
  const known = amount != null || pct != null;
  const up = (amount ?? pct ?? 0) >= 0;
  const tone = !known ? colors.mute : up ? colors.up : colors.down;
  return (
    <View style={styles.tile}>
      <Text style={styles.tileLabel}>{label}</Text>
      <Text style={[styles.tileAmount, { color: known ? colors.fg : colors.mute }]} numberOfLines={1}>
        {amount == null ? '—' : hidden ? '••••' : `${amount >= 0 ? '+' : '−'}${localMoney(Math.abs(amount))}`}
      </Text>
      <View style={[styles.pctPill, { backgroundColor: known ? `${tone}22` : 'rgba(255,255,255,0.06)' }]}>
        {known && <Icon name={up ? 'arrowUp' : 'arrowDown'} size={11} color={tone} strokeWidth={2.8} />}
        <Text style={[styles.pctText, { color: tone }]}>{pctLabel(pct)}</Text>
      </View>
    </View>
  );
}

function Action({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.action, pressed && { opacity: 0.7, transform: [{ scale: 0.97 }] }]}>
      <View style={styles.actionIcon}>
        <Icon name={icon} size={20} color={colors.fg} strokeWidth={2} />
      </View>
      <Text style={styles.actionText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 20,
    marginTop: 18,
    paddingTop: PAD,
    paddingBottom: PAD,
    borderRadius: 28,
    overflow: 'hidden',
    backgroundColor: 'rgba(18,17,16,0.72)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(217,208,174,0.28)',
    backgroundImage: 'linear-gradient(180deg, rgba(217,208,174,0.10) 0%, rgba(217,208,174,0) 38%)',
  },
  head: { paddingHorizontal: PAD, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.goldSoft },
  label: { fontFamily: fonts.semibold, fontSize: 13, letterSpacing: tracking(4, 13), textTransform: 'uppercase', color: colors.subtle },
  eyeBtn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.07)' },
  amountRow: { paddingHorizontal: PAD, marginTop: 6, flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10 },
  amount: { flexShrink: 1, fontFamily: fonts.extrabold, fontSize: 42, letterSpacing: tracking(-4, 42), color: '#FFFFFF' },
  cents: { fontFamily: fonts.bold, fontSize: 24, letterSpacing: tracking(-2, 24), color: 'rgba(255,255,255,0.45)' },
  scrubValue: { fontFamily: fonts.bold, fontSize: 14, color: colors.goldSoft },
  chart: { height: H, marginTop: 10 },
  rangeBadge: { position: 'absolute', top: 0, right: PAD, height: 22, paddingHorizontal: 8, borderRadius: 6, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.07)' },
  rangeText: { fontFamily: fonts.bold, fontSize: 10, letterSpacing: tracking(8, 10), color: colors.mute },
  tiles: { flexDirection: 'row', gap: 10, paddingHorizontal: PAD, marginTop: 14 },
  tile: { flex: 1, padding: 12, borderRadius: 18, gap: 4, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.1)' },
  tileLabel: { fontFamily: fonts.medium, fontSize: 12, color: colors.mute },
  tileAmount: { fontFamily: fonts.extrabold, fontSize: 18, letterSpacing: tracking(-2, 18) },
  pctPill: { alignSelf: 'flex-start', height: 22, paddingHorizontal: 7, borderRadius: 11, flexDirection: 'row', alignItems: 'center', gap: 3 },
  pctText: { fontFamily: fonts.bold, fontSize: 12 },
  footer: { paddingHorizontal: PAD, marginTop: 12 },
  actions: { flexDirection: 'row', justifyContent: 'space-around', paddingHorizontal: PAD, marginTop: 18 },
  action: { alignItems: 'center', gap: 7, minWidth: 80 },
  actionIcon: { width: 52, height: 40, alignItems: 'center', justifyContent: 'center' },
  actionText: { fontFamily: fonts.semibold, fontSize: 13, color: colors.subtle },
});
