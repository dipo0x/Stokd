import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon } from '@/components/Icon';
import { blockedText, type Blocked } from '@/lib/eligibility';
import { useT } from '@/lib/i18n';
import { colors, fonts, tracking } from '@/theme';

/** Stands in for Buy buttons when this person can't trade where they live or connect from. Prices stay. */
export function TradeBlocked({ reason, style }: { reason: Blocked; style?: StyleProp<ViewStyle> }) {
  const t = useT();
  return (
    <View accessibilityRole="text" style={[styles.card, style]}>
      <View style={styles.icon}>
        <Icon name="globe" size={20} color={colors.goldSoft} />
      </View>
      <View style={styles.text}>
        <Text style={styles.title}>{blockedText(reason)}</Text>
        <Text style={styles.note}>{t('residence.blocked.note')}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 22, backgroundColor: colors.card, paddingVertical: 14, paddingHorizontal: 16 },
  icon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.07)' },
  text: { flex: 1, gap: 2 },
  title: { fontFamily: fonts.bold, fontSize: 15, letterSpacing: tracking(-0.5, 15), color: colors.fg },
  note: { fontFamily: fonts.medium, fontSize: 13, letterSpacing: tracking(-0.3, 13), color: colors.mute },
});
