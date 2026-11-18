import { useStockIcons } from '@/features/stocks/useStockIcons';
import { useStockNames } from '@/lib/stockNames';
import * as Haptics from 'expo-haptics';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { OpenSquad } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { colors, fonts, tracking } from '@/theme';

import { SeatBar } from '@/features/squads/SeatBar';

import { compactDollars, tickerOf, timeLeft } from './format';
import { TickerBadge } from './TickerBadge';

export function ExploreRow({ squad, onPress }: { squad: OpenSquad; onPress: () => void }) {
  useStockNames();
  const t = useT();
  const ticker = tickerOf(squad);
  const iconOf = useStockIcons();
  // The price is drawn bigger than the words around it.
  const [seatBefore, seatAfter = ''] = t('home.squad.perSeat').split('{price}');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('home.squad.a11y', { ticker, taken: squad.seatsTaken, seats: squad.seats })}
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
            {t('home.squad.title', { ticker })}
          </Text>
          <Text style={styles.sub}>{timeLeft(squad.deadline)}</Text>
        </View>
        <View style={styles.right}>
          <Text style={styles.price}>
            {seatBefore}
            {compactDollars(BigInt(squad.seatPrice))}
            <Text style={styles.sub}>{seatAfter}</Text>
          </Text>
          <Text style={styles.sub}>{t(squad.seatsLeft === 1 ? 'home.squad.seatsLeft.one' : 'home.squad.seatsLeft.other', { count: squad.seatsLeft })}</Text>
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
