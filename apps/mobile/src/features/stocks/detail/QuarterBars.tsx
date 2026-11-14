import { StyleSheet, Text, View } from 'react-native';

import { colors, fonts } from '@/theme';

import { quarterLabel } from './fmt';

type Props = {
  data: { end: string; value: number | null }[];
  format: (v: number) => string;
  /** Bar colour for positive values; losses are always red. */
  color: string;
  height?: number;
};

/** One bar per fiscal quarter with its value on top. Losses hang below the zero line in red. */
export function QuarterBars({ data, format, color, height = 150 }: Props) {
  const values = data.map((d) => d.value ?? 0);
  const max = Math.max(...values, 0);
  const min = Math.min(...values, 0);
  const span = max - min || 1;
  const zero = (max / span) * height;

  return (
    <View>
      <View style={[styles.plot, { height: height + 34 }]}>
        {data.map((d, i) => {
          const v = d.value;
          const h = v == null ? 0 : Math.max(3, (Math.abs(v) / span) * height);
          const neg = v != null && v < 0;
          const latest = i === data.length - 1;
          return (
            <View key={d.end} style={styles.col}>
              <View style={{ height: zero + 18, justifyContent: 'flex-end', alignItems: 'center' }}>
                {v != null && !neg && <Text style={[styles.value, latest && styles.valueOn]}>{format(v)}</Text>}
                {!neg && (
                  <View
                    style={[
                      styles.bar,
                      { height: h, backgroundColor: color, opacity: latest ? 1 : 0.55 },
                    ]}
                  />
                )}
              </View>
              {neg && (
                <View style={{ alignItems: 'center' }}>
                  <View style={[styles.bar, styles.barDown, { height: h, opacity: latest ? 1 : 0.6 }]} />
                  <Text style={[styles.value, { color: colors.down }]}>{format(v)}</Text>
                </View>
              )}
            </View>
          );
        })}
      </View>
      <View style={styles.labels}>
        {data.map((d, i) => (
          <Text key={d.end} style={[styles.label, i === data.length - 1 && styles.labelOn]}>
            {quarterLabel(d.end)}
          </Text>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  plot: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  col: { flex: 1 },
  bar: { width: '78%', borderTopLeftRadius: 6, borderTopRightRadius: 6 },
  barDown: { backgroundColor: colors.down, borderTopLeftRadius: 0, borderTopRightRadius: 0, borderBottomLeftRadius: 6, borderBottomRightRadius: 6 },
  value: { marginBottom: 4, fontFamily: fonts.bold, fontSize: 9.5, color: colors.mute },
  valueOn: { color: colors.fg },
  labels: { marginTop: 6, flexDirection: 'row', gap: 6 },
  label: { flex: 1, textAlign: 'center', fontFamily: fonts.semibold, fontSize: 10, color: colors.mute },
  labelOn: { color: colors.fg },
});
