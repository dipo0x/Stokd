import * as Haptics from 'expo-haptics';
import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';

import { type HistoryRange } from '@/lib/api';
import { useT, type Key } from '@/lib/i18n';
import { colors, fonts } from '@/theme';

export type ChartMode = 'pnl' | 'value';

/** `label` is a translation key. */
const RANGES: { key: HistoryRange; label: Key }[] = [
  { key: '24h', label: 'portfolio.range.24h' },
  { key: '7d', label: 'portfolio.range.7d' },
  { key: '30d', label: 'portfolio.range.30d' },
  { key: 'all', label: 'portfolio.range.all' },
];

const H = 200;
const PAD = 10;

/** Edge-to-edge line: trend coloured, dashed where the range started, a dot on the latest point. */
export function HistoryChart({ series }: { series: number[] }) {
  const { width } = useWindowDimensions();
  const path = useMemo(() => {
    if (series.length < 2) return null;
    const min = Math.min(...series);
    const max = Math.max(...series);
    const span = max - min || 1;
    const y = (v: number) => PAD + (1 - (v - min) / span) * (H - PAD * 2);
    const pts = series.map((v, i) => [(i / (series.length - 1)) * (width - 8), y(v)] as const);
    const line = pts.map(([x, py], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${py.toFixed(1)}`).join(' ');
    return { line, area: `${line} L${width - 8} ${H} L0 ${H} Z`, base: y(series[0]!), end: pts[pts.length - 1]! };
  }, [series, width]);

  if (!path) {
    return (
      <Svg width={width} height={H}>
        <Line x1={20} y1={H / 2} x2={width - 20} y2={H / 2} stroke="rgba(255,255,255,0.25)" strokeWidth={1.5} strokeDasharray="4 6" />
      </Svg>
    );
  }
  const tone = series[series.length - 1]! >= series[0]! ? colors.up : colors.down;
  return (
    <Svg width={width} height={H}>
      <Defs>
        <LinearGradient id="pfill" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={tone} stopOpacity={0.22} />
          <Stop offset="1" stopColor={tone} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Line x1={0} y1={path.base} x2={width} y2={path.base} stroke="rgba(255,255,255,0.28)" strokeWidth={1.2} strokeDasharray="4 6" />
      <Path d={path.area} fill="url(#pfill)" />
      <Path d={path.line} stroke={tone} strokeWidth={2.2} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <Circle cx={path.end[0]} cy={path.end[1]} r={4.5} fill={tone} />
    </Svg>
  );
}

/** P&L / Balance on the left, the range on the right, both as pill segments. */
export function HistoryControls({
  mode,
  onMode,
  range,
  onRange,
}: {
  mode: ChartMode;
  onMode: (m: ChartMode) => void;
  range: HistoryRange;
  onRange: (r: HistoryRange) => void;
}) {
  const t = useT();
  return (
    <View style={styles.row}>
      <Segments items={[{ key: 'pnl', label: t('portfolio.pnl') }, { key: 'value', label: t('portfolio.balance') }]} value={mode} onChange={onMode} />
      <Segments items={RANGES.map((r) => ({ key: r.key, label: t(r.label) }))} value={range} onChange={onRange} />
    </View>
  );
}

function Segments<K extends string>({ items, value, onChange }: { items: { key: K; label: string }[]; value: K; onChange: (k: K) => void }) {
  return (
    <View style={styles.track}>
      {items.map((it) => (
        <Pressable
          key={it.key}
          accessibilityRole="button"
          accessibilityState={{ selected: value === it.key }}
          onPress={() => {
            if (value === it.key) return;
            Haptics.selectionAsync();
            onChange(it.key);
          }}
          style={[styles.seg, value === it.key && styles.segOn]}
        >
          <Text style={[styles.segText, value === it.key && { color: colors.fg }]}>{it.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { marginHorizontal: 20, marginTop: 14, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  track: { height: 40, padding: 4, borderRadius: 20, flexDirection: 'row', backgroundColor: 'rgba(255,255,255,0.06)' },
  seg: { minWidth: 40, paddingHorizontal: 12, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  segOn: { backgroundColor: 'rgba(255,255,255,0.13)' },
  segText: { fontFamily: fonts.bold, fontSize: 13.5, color: colors.mute },
});
