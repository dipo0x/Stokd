import { StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { colors, fonts } from '@/theme';

/** "+1.24%" / "−0.99%" with a sign; en dash when there's nothing to compare against. */
export const pctLabel = (pct: number | null | undefined) =>
  pct == null ? '—' : `${pct > 0 ? '+' : pct < 0 ? '−' : ''}${Math.abs(pct).toFixed(2)}%`;

/** Gain or loss: arrow icon plus percentage, green up and red down. Neutral when unknown. */
export function Change({ pct, suffix, size = 13 }: { pct: number | null | undefined; suffix?: string; size?: number }) {
  const known = pct != null;
  const up = known && pct >= 0;
  const tone = !known ? colors.mute : up ? colors.up : colors.down;
  return (
    <View style={styles.row}>
      {known && <Icon name={up ? 'arrowUp' : 'arrowDown'} size={size + 1} color={tone} strokeWidth={2.6} />}
      <Text style={[styles.text, { fontSize: size, color: tone }]}>
        {pctLabel(pct)}
        {suffix ? <Text style={styles.suffix}> {suffix}</Text> : null}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  text: { fontFamily: fonts.bold },
  suffix: { fontFamily: fonts.medium, color: colors.mute },
});
