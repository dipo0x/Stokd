import { router } from 'expo-router';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/Icon';
import { Liquid } from '@/components/Liquid';
import { useT, type Key } from '@/lib/i18n';
import { colors, fonts, tracking } from '@/theme';
import { GlassSurface, SHEET_GLASS } from '@/components/Glass';

const METHODS: { icon: IconName; title: Key; note: Key; route: '/add-money/receive' | '/add-money'; soon?: boolean }[] = [
  { icon: 'qr', title: 'stocks.deposit.crypto', note: 'stocks.deposit.crypto.note', route: '/add-money/receive' },
  { icon: 'card', title: 'stocks.deposit.cash', note: 'stocks.deposit.cash.note', route: '/add-money', soon: true },
];

/** "Deposit methods": where cash comes from when there isn't enough to buy. */
export function DepositSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} />
      <GlassSurface tint={SHEET_GLASS} style={[styles.sheet, { paddingBottom: insets.bottom + 22 }]}>
        <View style={styles.grab} />
        <Text style={styles.title}>{t('stocks.deposit.title')}</Text>
        {METHODS.map((m) => (
          <Liquid
            key={m.title}
            haptic="light"
            squash={0.96}
            onPress={() => {
              onClose();
              router.push(m.route);
            }}
            style={styles.row}
          >
            <View style={styles.rowInner}>
              <View style={styles.tile}>
                <Icon name={m.icon} size={26} color={colors.fg} strokeWidth={1.9} />
              </View>
              <View style={{ flex: 1 }}>
                <View style={styles.titleRow}>
                  <Text style={styles.rowTitle}>{t(m.title)}</Text>
                  {m.soon && <Text style={styles.soon}>{t('stocks.deposit.soon')}</Text>}
                </View>
                <Text style={styles.note}>{t(m.note)}</Text>
              </View>
              <Icon name="chevronRight" size={18} color={colors.dim} />
            </View>
          </Liquid>
        ))}
        <Text style={styles.fine}>{t('stocks.deposit.fine')}</Text>
      </GlassSurface>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: { paddingHorizontal: 16, paddingTop: 10, borderTopLeftRadius: 32, borderTopRightRadius: 32 },
  grab: { alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.22)' },
  title: { marginTop: 22, marginBottom: 18, textAlign: 'center', fontFamily: fonts.extrabold, fontSize: 22, letterSpacing: tracking(-2, 22), color: '#FFFFFF' },
  row: { height: 96, marginBottom: 12, borderRadius: 28 },
  rowInner: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 16, paddingLeft: 14, paddingRight: 18 },
  tile: { width: 64, height: 64, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rowTitle: { fontFamily: fonts.extrabold, fontSize: 19, color: '#FFFFFF' },
  soon: { overflow: 'hidden', paddingHorizontal: 9, paddingVertical: 3, borderRadius: 8, fontFamily: fonts.bold, fontSize: 12, color: colors.mute, backgroundColor: 'rgba(255,255,255,0.08)' },
  note: { marginTop: 4, fontFamily: fonts.medium, fontSize: 14.5, lineHeight: 14.5 * 1.3, color: colors.mute },
  fine: { marginTop: 4, textAlign: 'center', fontFamily: fonts.medium, fontSize: 12.5, color: colors.dim },
});
