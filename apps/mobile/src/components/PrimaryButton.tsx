import * as Haptics from 'expo-haptics';
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { colors, fonts, tracking } from '@/theme';

type Props = {
  label: string;
  onPress: () => void;
  leading?: ReactNode;
  trailing?: ReactNode;
  /** `between` pins icons to the edges; `center` groups icon and label. */
  layout?: 'between' | 'center';
  /** Hugs its content instead of filling the row. */
  compact?: boolean;
  disabled?: boolean;
  /** Swaps the trailing icon (or the leading one, when there is none) for a spinner. */
  loading?: boolean;
  /** Extra layout, such as a minimum width. */
  style?: StyleProp<ViewStyle>;
};

export function PrimaryButton({
  label,
  onPress,
  leading,
  trailing,
  layout = 'between',
  compact,
  disabled,
  loading,
  style,
}: Props) {
  const spinner = <ActivityIndicator size="small" color={colors.ink} />;
  const lead = loading && !trailing ? spinner : leading;
  const trail = loading && trailing ? spinner : trailing;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled, busy: loading }}
      disabled={disabled || loading}
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        onPress();
      }}
      style={({ pressed }) => [
        styles.button,
        layout === 'center' ? styles.center : styles.between,
        compact && styles.compact,
        pressed && styles.pressed,
        disabled && styles.disabled,
        style,
      ]}
    >
      {layout === 'between' ? <View style={styles.slot}>{lead}</View> : lead}
      <Text style={styles.label}>{label}</Text>
      {layout === 'between' ? <View style={styles.slot}>{trail}</View> : trail}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    alignSelf: 'stretch',
    height: 50,
    borderRadius: 25,
    paddingHorizontal: 26,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundImage: 'linear-gradient(180deg, #F4F2ED, #DEDAD1)',
    boxShadow: '0 8px 24px rgba(0,0,0,0.35), inset 0 1px 0 rgba(255,255,255,0.9)',
  },
  between: { justifyContent: 'space-between' },
  center: { justifyContent: 'center' },
  compact: { alignSelf: 'center', paddingLeft: 7, paddingRight: 22, gap: 12 },
  pressed: { transform: [{ scale: 0.98 }], opacity: 0.92 },
  disabled: { opacity: 0.45 },
  slot: { width: 20, height: 20, alignItems: 'center', justifyContent: 'center' },
  label: {
    fontFamily: fonts.bold,
    fontSize: 15.5,
    letterSpacing: tracking(-0.5, 17),
    color: colors.ink,
  },
});
