import { StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { formatShares } from '@/features/home/numbers';
import { TickerBadge } from '@/features/home/TickerBadge';
import type { BoostGrant } from '@/lib/api';
import { colors, fonts, tracking } from '@/theme';

import { timeLeft } from './format';

const GOLD = '#FFC857';

/** Bonus stock still locked, with the countdown and what selling early would give up. Hidden when empty. */
export function BoostVault({ boosts }: { boosts: BoostGrant[] }) {
  const locked = boosts.filter((b) => b.status === 'locked');
  const vested = boosts.filter((b) => b.status === 'vested').length;
  const lost = boosts.filter((b) => b.status === 'forfeited').length;
  if (boosts.length === 0) return null;

  return (
    <View>
      <Text style={styles.h2}>Boost vault</Text>
      <Text style={styles.sub}>
        {locked.length > 0
          ? 'Bonus stock unlocks after seven days. Sell before then and it goes to your squadmates.'
          : `${vested} unlocked${lost ? `, ${lost} given up` : ''}`}
      </Text>
      <View style={styles.list}>
        {locked.map((b) => {
          const ticker = (b.symbol ?? '?').replace(/c$/, '');
          return (
            <View key={`${b.poolId}-${b.squadId}`} style={styles.row}>
              <TickerBadge ticker={ticker} size={44} icon={b.icon} />
              <View style={styles.text}>
                <Text style={styles.amount}>
                  +{formatShares(b.stockAmount, b.decimals)} {ticker}
                </Text>
                <Text style={styles.meta}>Squad #{b.squadId}</Text>
              </View>
              <View style={styles.clock}>
                <Icon name="clock" size={14} color={GOLD} />
                <Text style={styles.clockText}>{timeLeft(b.vestsAt)}</Text>
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  h2: { marginHorizontal: 20, marginTop: 30, fontFamily: fonts.extrabold, fontSize: 25, letterSpacing: tracking(-3, 25), color: colors.fg },
  sub: { marginHorizontal: 20, marginTop: 3, fontFamily: fonts.medium, fontSize: 14, lineHeight: 14 * 1.4, color: colors.mute },
  list: { marginHorizontal: 20, marginTop: 12, gap: 8 },
  row: {
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 22,
    backgroundImage: 'linear-gradient(110deg, rgba(255,200,87,0.2), rgba(255,200,87,0.04) 80%)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,200,87,0.35)',
  },
  text: { flex: 1, gap: 2 },
  amount: { fontFamily: fonts.extrabold, fontSize: 17, color: colors.fg },
  meta: { fontFamily: fonts.medium, fontSize: 13, color: colors.mute },
  clock: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, height: 28, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.3)' },
  clockText: { fontFamily: fonts.bold, fontSize: 13, color: GOLD },
});
