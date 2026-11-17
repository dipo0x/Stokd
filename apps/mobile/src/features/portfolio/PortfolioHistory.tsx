import * as Haptics from 'expo-haptics';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { Sparkline } from '@/features/home/Sparkline';
import { type HistoryRange } from '@/lib/api';
import { useQuery } from '@/lib/cache';
import { queries } from '@/lib/queries';
import { colors, fonts, tracking } from '@/theme';

const RANGES: { key: HistoryRange; label: string }[] = [
  { key: '24h', label: '24H' },
  { key: '7d', label: '7D' },
  { key: '30d', label: '30D' },
  { key: 'all', label: 'All' },
];

const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });

/** Value (or profit and loss) over time. Fills in as the server records more points for this wallet. */
export function PortfolioHistory({ handle }: { handle: string }) {
  const { width } = useWindowDimensions();
  const [range, setRange] = useState<HistoryRange>('7d');
  const [mode, setMode] = useState<'value' | 'pnl'>('value');
  const points = useQuery(queries.portfolioHistory(handle, range)).data ?? null;

  const series = useMemo(
    () => (points ?? []).map((p) => (mode === 'value' ? p.value : p.value - p.invested)),
    [points, mode],
  );
  const first = series[0];
  const last = series[series.length - 1];
  const change = first !== undefined && last !== undefined ? last - first : null;

  return (
    <View style={styles.wrap}>
      <View style={styles.top}>
        <View style={styles.modes}>
          {(['value', 'pnl'] as const).map((m) => (
            <Pressable
              key={m}
              accessibilityRole="button"
              onPress={() => {
                Haptics.selectionAsync();
                setMode(m);
              }}
            >
              <Text style={[styles.mode, mode === m ? styles.on : styles.off]}>{m === 'value' ? 'Value' : 'Profit & loss'}</Text>
            </Pressable>
          ))}
        </View>
        {change !== null && series.length > 1 && (
          <Text style={[styles.change, { color: change >= 0 ? colors.up : colors.down }]}>
            {change >= 0 ? '+' : '−'}
            {money(Math.abs(change))}
          </Text>
        )}
      </View>

      <View style={styles.chart}>
        {series.length > 1 ? (
          <Sparkline data={series} width={width - 40} height={150} />
        ) : (
          <Text style={styles.empty}>
            {points === null ? ' ' : 'Your chart starts here. It fills in as the app records your portfolio through the day.'}
          </Text>
        )}
      </View>

      <View style={styles.ranges}>
        {RANGES.map((r) => (
          <Pressable
            key={r.key}
            accessibilityRole="button"
            onPress={() => {
              Haptics.selectionAsync();
              setRange(r.key);
            }}
            style={[styles.range, range === r.key && styles.rangeOn]}
          >
            <Text style={[styles.rangeText, range === r.key ? styles.on : styles.off]}>{r.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 18, gap: 10 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  modes: { flexDirection: 'row', gap: 16 },
  mode: { fontFamily: fonts.bold, fontSize: 14.5, letterSpacing: tracking(-0.4, 14.5) },
  on: { color: colors.fg },
  off: { color: colors.mute },
  change: { fontFamily: fonts.bold, fontSize: 14.5 },
  chart: { height: 150, justifyContent: 'center' },
  empty: { textAlign: 'center', paddingHorizontal: 24, fontFamily: fonts.medium, fontSize: 13.5, lineHeight: 19, color: colors.mute },
  ranges: { flexDirection: 'row', justifyContent: 'space-between' },
  range: { flex: 1, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 17 },
  rangeOn: { backgroundColor: 'rgba(255,255,255,0.09)' },
  rangeText: { fontFamily: fonts.bold, fontSize: 13 },
});
