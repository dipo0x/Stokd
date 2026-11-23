import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { useQuery } from '@/lib/cache';
import { useT } from '@/lib/i18n';
import { queries } from '@/lib/queries';
import { colors, fonts } from '@/theme';

/**
 * "Waiting for your phone": Ondo purchases whose USDC has reached Solana and that need this phone's approval,
 * including ones started on the website (which has no Solana key). Tapping opens the order on its stock page.
 * Shows nothing when there are none, or when the list can't be read.
 */
export function PendingOndoBanner({ style }: { style?: object }) {
  const t = useT();
  const orders = useQuery(queries.pendingOndo()).data ?? [];
  const first = orders[0];
  if (!first) return null;
  // The token's own page: it always offers this order's token, whichever issuer the stock list prefers right now.
  const page = first.mint;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: '/stock/[address]', params: { address: page, order: first.requestId } })}
      style={({ pressed }) => [styles.card, style, pressed && { opacity: 0.85 }]}
    >
      <View style={styles.icon}>
        <Icon name="clock" size={18} color={colors.goldSoft} strokeWidth={1.9} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.title} numberOfLines={1}>
          {t('eq.waiting.title', { symbol: first.symbol })}
        </Text>
        <Text style={styles.body} numberOfLines={2}>
          {orders.length > 1 ? t('eq.waiting.more', { n: orders.length }) : t('eq.waiting.body')}
        </Text>
      </View>
      <Icon name="chevronRight" size={18} color={colors.dim} strokeWidth={2} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 16,
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.06)' },
  title: { fontFamily: fonts.bold, fontSize: 15, color: colors.fg },
  body: { marginTop: 2, fontFamily: fonts.medium, fontSize: 12.5, lineHeight: 17, color: colors.mute },
});
