import * as Haptics from 'expo-haptics';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { useT } from '@/lib/i18n';
import { colors, fonts, tracking } from '@/theme';
import { GlassSurface, SHEET_GLASS } from '@/components/Glass';

export type Option = { id: string; label: string };

type Props = {
  visible: boolean;
  title: string;
  options: Option[];
  selected: string | null;
  onSelect: (id: string) => void;
  onClose: () => void;
};

/** Pick one option from a bottom sheet in the app's own look. Tapping a row selects it and closes. */
export function OptionSheet({ visible, title, options, selected, onSelect, onClose }: Props) {
  const t = useT();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityLabel={t('common.close')} style={styles.scrim} onPress={onClose} />
      <GlassSurface tint={SHEET_GLASS} style={[styles.sheet, { paddingBottom: insets.bottom + 12 }]}>
        <View style={styles.grab} />
        <Text style={styles.title}>{title}</Text>
        <ScrollView style={styles.list} showsVerticalScrollIndicator={false} bounces={options.length > 7}>
          {options.map((o) => {
            const on = o.id === selected;
            return (
              <Pressable
                key={o.id}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                onPress={() => {
                  Haptics.selectionAsync();
                  onSelect(o.id);
                  onClose();
                }}
                style={({ pressed }) => [styles.row, on && styles.rowOn, pressed && { opacity: 0.6 }]}
              >
                <Text style={[styles.label, on && { color: colors.fg }]}>{o.label}</Text>
                {on && <Icon name="check" size={17} color={colors.fg} strokeWidth={2.6} />}
              </Pressable>
            );
          })}
        </ScrollView>
      </GlassSurface>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: { maxHeight: '68%', paddingHorizontal: 12, paddingTop: 8, borderTopLeftRadius: 32, borderTopRightRadius: 32 },
  grab: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.18)' },
  title: { marginTop: 18, marginBottom: 10, paddingHorizontal: 12, fontFamily: fonts.semibold, fontSize: 14, letterSpacing: tracking(0.2, 14), color: colors.mute },
  list: { flexGrow: 0 },
  row: { height: 54, paddingHorizontal: 14, borderRadius: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  rowOn: { backgroundColor: 'rgba(255,255,255,0.08)' },
  label: { fontFamily: fonts.semibold, fontSize: 17, letterSpacing: tracking(-0.5, 17), color: colors.subtle },
});
