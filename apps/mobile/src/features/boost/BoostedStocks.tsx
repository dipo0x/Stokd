import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { TickerBadge } from '@/features/home/TickerBadge';
import type { BoostPool } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { colors, fonts, tracking } from '@/theme';

import { ratePct, timeLeft, usdShort } from './format';

const GOLD = '#FFC857';

/** Home section: stocks with a live boost pool, best rate first. Renders nothing when there are none. */
export function BoostedStocks({ pools }: { pools: BoostPool[] }) {
  const t = useT();
  if (pools.length === 0) return null;
  return (
    <View>
      <View style={styles.head}>
        <View>
          <Text style={styles.h2}>{t('boost.stocks.title')}</Text>
          <Text style={styles.sub}>{t('boost.stocks.sub')}</Text>
        </View>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {pools.map((p) => {
          const ticker = (p.stock.symbol ?? '?').replace(/c$/, '');
          return (
            <Pressable
              key={p.poolId}
              accessibilityRole="button"
              accessibilityLabel={t('boost.stocks.a11y', { ticker, rate: ratePct(p.rateBps) })}
              onPress={() => {
                Haptics.selectionAsync();
                router.push({ pathname: '/stock/[address]', params: { address: p.stock.address } });
              }}
              style={({ pressed }) => [styles.card, pressed && { opacity: 0.85 }]}
            >
              <View style={styles.top}>
                <TickerBadge ticker={ticker} size={40} icon={p.stock.icon} />
                <View style={styles.bolt}>
                  <Icon name="bolt" size={12} color="#1A1206" strokeWidth={0} filled />
                </View>
              </View>
              <Text style={styles.ticker}>{ticker}</Text>
              <Text style={styles.rate}>+{ratePct(p.rateBps)}</Text>
              <Text style={styles.meta}>
                {t('boost.stocks.meta', { amount: usdShort(p.remaining), time: timeLeft(p.endsAt) })}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { marginHorizontal: 20, marginTop: 30, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  h2: { fontFamily: fonts.extrabold, fontSize: 25, letterSpacing: tracking(-3, 25), color: colors.fg },
  sub: { marginTop: 2, fontFamily: fonts.medium, fontSize: 14.5, color: colors.mute },
  row: { paddingHorizontal: 20, paddingTop: 14, gap: 12 },
  card: {
    width: 158,
    padding: 14,
    gap: 3,
    borderRadius: 24,
    backgroundImage: 'linear-gradient(150deg, rgba(255,200,87,0.28), rgba(255,140,60,0.08) 80%)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,200,87,0.4)',
  },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  bolt: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: GOLD },
  ticker: { fontFamily: fonts.bold, fontSize: 15, color: colors.fg },
  rate: { fontFamily: fonts.extrabold, fontSize: 32, letterSpacing: tracking(-3.5, 32), color: GOLD },
  meta: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.subtle },
});
