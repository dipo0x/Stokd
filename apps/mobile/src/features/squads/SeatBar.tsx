import { StyleSheet, View } from 'react-native';

import { colors } from '@/theme';

/** One segment per seat (a plain bar past 12 seats): taken seats are lit, open ones are dim. */
export function SeatBar({ seats, taken }: { seats: number; taken: number }) {
  if (seats > 12) {
    return (
      <View style={styles.solid}>
        <View style={[styles.solidFill, { width: `${Math.min(100, (taken / seats) * 100)}%` }]} />
      </View>
    );
  }
  return (
    <View style={styles.row}>
      {Array.from({ length: seats }, (_, i) => (
        <View key={i} style={[styles.seg, i < taken && styles.on]} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 4 },
  seg: { flex: 1, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.12)' },
  on: { backgroundColor: colors.goldSoft },
  solid: { height: 4, borderRadius: 2, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.12)' },
  solidFill: { height: 4, backgroundColor: colors.goldSoft },
});
