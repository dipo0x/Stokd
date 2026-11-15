import { StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import type { BoostPool } from '@/lib/api';
import { colors, fonts, tracking } from '@/theme';

import { ratePct, timeLeft, usdShort } from './format';

const GOLD = '#FFC857';

/**
 * Stock page card for a live boost pool: what you earn, how much is left, when it ends. Shows the
 * best pool; says so when there are more. Nothing renders when no sponsor has a pool open.
 */
export function BoostCard({ pools, ticker }: { pools: BoostPool[]; ticker: string }) {
  if (pools.length === 0) return null;
  const best = pools[0]!;
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <View style={styles.badge}>
          <Icon name="bolt" size={14} color="#1A1206" strokeWidth={0} filled />
          <Text style={styles.badgeText}>BOOST</Text>
        </View>
        <Text style={styles.rate}>+{ratePct(best.rateBps)}</Text>
      </View>
      <Text style={styles.title}>Extra {ticker} on every seat</Text>
      <Text style={styles.body}>
        Fill a squad for {ticker} and a sponsor adds {ratePct(best.rateBps)} bonus stock to each seat, up to {usdShort(best.capPerBuyer)} per
        person. Hold {best.vestDays} days to keep it.
      </Text>
      <View style={styles.stats}>
        <View style={styles.stat}>
          <Text style={styles.statValue}>{usdShort(best.remaining)}</Text>
          <Text style={styles.statLabel}>left in pool</Text>
        </View>
        <View style={styles.stat}>
          <Text style={styles.statValue}>{timeLeft(best.endsAt)}</Text>
          <Text style={styles.statLabel}>until it ends</Text>
        </View>
        <View style={styles.stat}>
          <Text style={styles.statValue}>{best.vestDays} days</Text>
          <Text style={styles.statLabel}>to unlock</Text>
        </View>
      </View>
      {best.gate && <Text style={styles.note}>Holders of the sponsor’s community token only.</Text>}
      {pools.length > 1 && <Text style={styles.note}>{pools.length - 1} more {pools.length === 2 ? 'pool' : 'pools'} for this stock.</Text>}
      <Text style={styles.fine}>Sell inside {best.vestDays} days and the unlocked bonus goes to the squadmates who held.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 20,
    marginTop: 26,
    padding: 18,
    gap: 8,
    borderRadius: 26,
    backgroundImage: 'linear-gradient(135deg, rgba(255,200,87,0.26), rgba(255,140,60,0.08) 70%)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,200,87,0.45)',
  },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, height: 24, borderRadius: 12, backgroundColor: GOLD },
  badgeText: { fontFamily: fonts.extrabold, fontSize: 11.5, letterSpacing: 1.2, color: '#1A1206' },
  rate: { fontFamily: fonts.extrabold, fontSize: 30, letterSpacing: tracking(-3, 30), color: GOLD },
  title: { fontFamily: fonts.extrabold, fontSize: 20, letterSpacing: tracking(-2, 20), color: colors.fg },
  body: { fontFamily: fonts.medium, fontSize: 14.5, lineHeight: 14.5 * 1.4, color: colors.body },
  stats: { marginTop: 6, flexDirection: 'row', gap: 8 },
  stat: { flex: 1, padding: 10, gap: 2, borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.25)' },
  statValue: { fontFamily: fonts.extrabold, fontSize: 16, color: colors.fg },
  statLabel: { fontFamily: fonts.medium, fontSize: 11.5, color: colors.mute },
  note: { fontFamily: fonts.semibold, fontSize: 12.5, color: GOLD },
  fine: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 12 * 1.45, color: colors.dim },
});
