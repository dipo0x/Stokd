import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon, type IconName } from '@/components/Icon';
import { ReceiptLinks } from '@/features/receipts/ReceiptLinks';
import type { EquivalentOrder } from '@/lib/api';
import { useQuery } from '@/lib/cache';
import { localMoney } from '@/lib/currency';
import { intlTag, useT, type Key } from '@/lib/i18n';
import { useViewNetwork } from '@/lib/network';
import { queries } from '@/lib/queries';
import { colors, fonts } from '@/theme';

/** Issuers' own names: proper nouns, the same in every language. */
const ISSUER: Record<string, string> = { ondo: 'Ondo', backpack: 'Backpack', xstocks: 'xStocks' };

type Plain = 'done' | 'moving' | 'phone' | 'failed' | 'returned';
const PLAIN: Record<Plain, { key: Key; icon: IconName; tone: string }> = {
  done: { key: 'activity.orders.done', icon: 'check', tone: colors.up },
  moving: { key: 'activity.orders.moving', icon: 'clock', tone: colors.goldSoft },
  phone: { key: 'activity.orders.phone', icon: 'clock', tone: colors.goldSoft },
  failed: { key: 'activity.orders.failed', icon: 'close', tone: colors.mute },
  returned: { key: 'activity.orders.returned', icon: 'undo', tone: colors.mute },
};

/** Where an order stands, in one word: Ondo orders by their stage, one-step Relay orders by Relay's status. */
export function plainStatus(o: Pick<EquivalentOrder, 'stage' | 'status' | 'needsPhone'>): Plain {
  if (o.needsPhone || o.stage === 'awaiting_signature') return 'phone';
  if (o.stage === 'done' || (o.stage == null && o.status === 'success')) return 'done';
  if (o.stage === 'returned' || o.status === 'refund') return 'returned';
  if (o.stage === 'failed' || o.status === 'failure') return 'failed';
  return 'moving';
}

/**
 * Orders bought as another issuer's token on Solana, each opening to its public record (payment and receipt on
 * Base, delivery on Solana). Mainnet only; shows nothing when there are none or the list can't be read.
 */
export function EquivalentOrders() {
  const t = useT();
  const network = useViewNetwork();
  const orders = useQuery(network === 'mainnet' ? queries.equivalentOrders() : null).data;
  const [open, setOpen] = useState<string | null>(null);
  if (!orders?.length) return null;
  return (
    <View>
      <Text style={styles.group}>{t('activity.orders.title')}</Text>
      {orders.map((o) => {
        const plain = plainStatus(o);
        const p = PLAIN[plain];
        const expanded = open === o.requestId;
        return (
          <View key={o.requestId}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded }}
              onPress={() => setOpen(expanded ? null : o.requestId)}
              style={({ pressed }) => [styles.row, pressed && { opacity: 0.8 }]}
            >
              <View style={styles.icon}>
                <Icon name={p.icon} size={19} color={p.tone} strokeWidth={2} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle} numberOfLines={1}>
                  {o.symbol}
                </Text>
                <Text style={styles.rowSub} numberOfLines={1}>
                  {t('activity.orders.sub', {
                    issuer: ISSUER[o.issuer] ?? o.issuer,
                    date: new Date(o.createdAt).toLocaleDateString(intlTag(), { month: 'short', day: 'numeric' }),
                  })}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 2 }}>
                <Text style={[styles.amount, plain === 'returned' && { color: colors.mute }]}>{localMoney(Number(o.amountIn) / 1e6)}</Text>
                <Text style={[styles.status, (plain === 'moving' || plain === 'phone') && { color: colors.goldSoft }]}>{t(p.key)}</Text>
              </View>
              <Icon name={expanded ? 'chevronDown' : 'chevronRight'} size={16} color={colors.dim} strokeWidth={2} />
            </Pressable>
            {expanded && (
              <View style={styles.detail}>
                {plain === 'phone' && (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => router.push({ pathname: '/stock/[address]', params: { address: o.mint, order: o.requestId } })}
                    style={({ pressed }) => [styles.approve, pressed && { opacity: 0.85 }]}
                  >
                    <Text style={styles.approveText}>{t('activity.orders.approve')}</Text>
                    <Icon name="chevronRight" size={16} color={colors.ink} strokeWidth={2.2} />
                  </Pressable>
                )}
                <ReceiptLinks order={{ ...o, jupiter: o.route === 'ondo' && o.solanaTx ? { signature: o.solanaTx } : null }} solana={o.recipient ?? undefined} />
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { marginTop: 26, marginBottom: 4, fontFamily: fonts.bold, fontSize: 13, color: colors.mute },
  row: { paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 14 },
  icon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.07)' },
  rowTitle: { fontFamily: fonts.bold, fontSize: 16, color: colors.fg },
  rowSub: { marginTop: 2, fontFamily: fonts.medium, fontSize: 13, color: colors.mute },
  amount: { fontFamily: fonts.bold, fontSize: 16, color: colors.fg },
  status: { fontFamily: fonts.medium, fontSize: 12, color: colors.mute },
  detail: { marginLeft: 58, marginBottom: 8, gap: 10 },
  approve: { alignSelf: 'flex-start', height: 38, paddingHorizontal: 14, borderRadius: 19, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.goldSoft },
  approveText: { fontFamily: fonts.bold, fontSize: 13.5, color: colors.ink },
});
