import { useEffect, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { fetchXOrders } from '@/lib/api';
import { useT, type Key } from '@/lib/i18n';
import { receiptLinks, type ReceiptLink, type ReceiptOrder } from '@/lib/receipts';
import { solanaAddress } from '@/lib/wallet';
import { colors, fonts } from '@/theme';

const LABEL: Record<ReceiptLink['kind'], Key> = {
  paid: 'receipt.paid',
  receipt: 'receipt.onBase',
  receiptPending: 'receipt.pending',
  delivered: 'receipt.delivered',
  balance: 'receipt.balance',
};
const ICON = { paid: 'arrowUp', receipt: 'receipt', receiptPending: 'clock', delivered: 'arrowDown', balance: 'wallet' } as const;

/**
 * The public record of an order bought off Base: payment and receipt on Base, delivery and balance on Solana,
 * with one line on who is trusted for what. With `follow`, it checks back for the receipt until Stokd writes it.
 */
export function ReceiptLinks({ order, solana, follow }: { order: ReceiptOrder; solana?: string | null; follow?: boolean }) {
  const t = useT();
  const [latest, setLatest] = useState<ReceiptOrder>(order);
  // The balance falls back to this phone's own Solana address: the one these stocks are delivered to.
  const [own, setOwn] = useState<string | null>(null);
  useEffect(() => {
    if (solana !== undefined) return;
    solanaAddress().then(setOwn, () => setOwn(null));
  }, [solana]);
  useEffect(() => setLatest((l) => ({ ...l, ...order })), [order]);

  const waiting = follow && !latest.attestationUid && (latest.status === 'pending' || latest.status === 'success');
  useEffect(() => {
    if (!waiting) return;
    let tries = 0;
    const timer = setInterval(async () => {
      // About ten minutes at most: a receipt is written within a minute or two of delivery.
      if (++tries > 60) return clearInterval(timer);
      const o = (await fetchXOrders().catch(() => [])).find((x) => x.requestId === order.requestId);
      if (o) setLatest((l) => ({ ...l, ...o }));
    }, 10_000);
    return () => clearInterval(timer);
  }, [waiting, order.requestId]);

  const links = receiptLinks(latest, solana === undefined ? own : solana);
  if (!links.length) return null;
  return (
    <View style={styles.wrap}>
      {links.map((l) => (
        <Pressable
          key={l.kind}
          disabled={!l.url}
          onPress={() => l.url && Linking.openURL(l.url)}
          accessibilityRole={l.url ? 'link' : 'text'}
          style={({ pressed }) => [styles.row, pressed && styles.pressed]}
        >
          <Icon name={ICON[l.kind]} size={17} color={l.url ? colors.fg : colors.dim} />
          <Text style={[styles.label, !l.url && styles.quiet]}>{t(LABEL[l.kind])}</Text>
          {l.url && <Icon name="arrowRight" size={15} color={colors.mute} />}
        </Pressable>
      ))}
      <Text style={styles.trust}>{t('receipt.trust')}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignSelf: 'stretch', marginTop: 16, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.05)', paddingHorizontal: 14, paddingTop: 4, paddingBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11 },
  pressed: { opacity: 0.6 },
  label: { flex: 1, fontFamily: fonts.semibold, fontSize: 14, color: colors.fg },
  quiet: { color: colors.mute },
  trust: { marginTop: 4, fontFamily: fonts.medium, fontSize: 12, lineHeight: 17, color: colors.dim },
});
