import { useStockIcons } from '@/features/stocks/useStockIcons';
import * as Haptics from 'expo-haptics';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { OpenSquad } from '@/lib/api';
import { colors, fonts, tracking } from '@/theme';

import { compactDollars, shortAddress, tickerOf, timeLeft } from './format';
import { paletteFor, TickerBadge } from './TickerBadge';

export function ExploreRow({ squad, onPress }: { squad: OpenSquad; onPress: () => void }) {
  const ticker = tickerOf(squad);
  const iconOf = useStockIcons();
  const p = paletteFor(ticker);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${ticker} squad, ${squad.seatsTaken} of ${squad.seats} seats`}
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        onPress();
      }}
      style={({ pressed }) => [
        styles.row,
        { backgroundImage: `linear-gradient(100deg, ${p.tint}, rgba(26,25,23,0) 70%)` },
        pressed && styles.pressed,
      ]}
    >
      <TickerBadge ticker={ticker} size={44} icon={iconOf(squad.stock.address)} />
      <View style={styles.middle}>
        <Text style={styles.title} numberOfLines={1}>
          {ticker}c squad
        </Text>
        <Text style={styles.sub}>
          {squad.seatsTaken} of {squad.seats} seats  ·  {timeLeft(squad.deadline)}
        </Text>
      </View>
      <View style={styles.right}>
        <Text style={styles.price}>{compactDollars(BigInt(squad.seatPrice))}</Text>
        <Text style={styles.by}>{shortAddress(squad.creator)}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    marginTop: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderRadius: 22,
    backgroundColor: colors.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.09)',
  },
  pressed: { opacity: 0.7 },
  middle: { flex: 1, gap: 3 },
  title: { fontFamily: fonts.bold, fontSize: 16, letterSpacing: tracking(-0.5, 16), color: colors.fg },
  sub: { fontFamily: fonts.medium, fontSize: 13.5, letterSpacing: tracking(-0.5, 13.5), color: colors.mute },
  right: { alignItems: 'flex-end', gap: 3 },
  price: { fontFamily: fonts.bold, fontSize: 16, letterSpacing: tracking(-0.5, 16), color: colors.fg },
  by: { fontFamily: fonts.medium, fontSize: 13, letterSpacing: tracking(-0.5, 13), color: colors.mute },
});
