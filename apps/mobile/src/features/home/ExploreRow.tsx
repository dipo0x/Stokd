import { useStockIcons } from '@/features/stocks/useStockIcons';
import { useStockNames } from '@/lib/stockNames';
import * as Haptics from 'expo-haptics';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { OpenSquad } from '@/lib/api';
import { colors, fonts, tracking } from '@/theme';

import { SeatBar } from '@/features/squads/SeatBar';

import { compactDollars, tickerOf, timeLeft } from './format';
import { TickerBadge } from './TickerBadge';

export function ExploreRow({ squad, onPress }: { squad: OpenSquad; onPress: () => void }) {
  useStockNames();
  const ticker = tickerOf(squad);
  const iconOf = useStockIcons();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${ticker} squad, ${squad.seatsTaken} of ${squad.seats} seats`}
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        onPress();
      }}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View style={styles.top}>
        <TickerBadge ticker={ticker} size={44} icon={iconOf(squad.stock.address)} />
        <View style={styles.middle}>
          <Text style={styles.title} numberOfLines={1}>
            {ticker} squad
          </Text>
          <Text style={styles.sub}>{timeLeft(squad.deadline)}</Text>
        </View>
        <View style={styles.right}>
          <Text style={styles.price}>{compactDollars(BigInt(squad.seatPrice))}<Text style={styles.sub}> a seat</Text></Text>
          <Text style={styles.sub}>{squad.seatsLeft === 1 ? '1 seat left' : `${squad.seatsLeft} seats left`}</Text>
        </View>
      </View>
      <SeatBar seats={squad.seats} taken={squad.seatsTaken} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { marginTop: 8, padding: 14, gap: 14, borderRadius: 22, backgroundColor: colors.card },
  top: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  pressed: { opacity: 0.7 },
  middle: { flex: 1, gap: 3 },
  title: { fontFamily: fonts.bold, fontSize: 16, letterSpacing: tracking(-0.5, 16), color: colors.fg },
  sub: { fontFamily: fonts.medium, fontSize: 13.5, letterSpacing: tracking(-0.5, 13.5), color: colors.mute },
  right: { alignItems: 'flex-end', gap: 3 },
  price: { fontFamily: fonts.bold, fontSize: 16, letterSpacing: tracking(-0.5, 16), color: colors.fg },
});
