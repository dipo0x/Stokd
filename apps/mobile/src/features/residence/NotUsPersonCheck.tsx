import * as Haptics from 'expo-haptics';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { useT } from '@/lib/i18n';
import { colors, fonts, tracking } from '@/theme';

/** The required "I am not a US person" box, with the one-line reason under it. */
export function NotUsPersonCheck({ checked, onChange }: { checked: boolean; onChange: (next: boolean) => void }) {
  const t = useT();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={t('residence.confirmA11y')}
      onPress={() => {
        Haptics.selectionAsync();
        onChange(!checked);
      }}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.8 }]}
    >
      <View style={[styles.box, checked && styles.boxOn]}>{checked && <Icon name="check" size={14} color={colors.ink} strokeWidth={3} />}</View>
      <View style={styles.text}>
        <Text style={styles.label}>{t('residence.confirm')}</Text>
        <Text style={styles.note}>{t('residence.why')}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, borderRadius: 22, backgroundColor: colors.card, padding: 16 },
  box: {
    width: 24,
    height: 24,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: colors.dim,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  boxOn: { backgroundColor: colors.goldSoft, borderColor: colors.goldSoft },
  text: { flex: 1, gap: 4 },
  label: { fontFamily: fonts.bold, fontSize: 15, lineHeight: 20, letterSpacing: tracking(-0.5, 15), color: colors.fg },
  note: { fontFamily: fonts.medium, fontSize: 13, lineHeight: 18, letterSpacing: tracking(-0.3, 13), color: colors.mute },
});
