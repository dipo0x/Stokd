import * as Haptics from 'expo-haptics';
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { colors, fonts, tracking } from '@/theme';

import { GOLD_GLASS, GlassSurface, liquid } from './Glass';

const GOLD_GLASS_OFF = 'rgba(217,208,174,0.32)';

const PADDING_KEYS = ['padding', 'paddingHorizontal', 'paddingLeft', 'paddingRight', 'paddingStart', 'paddingEnd', 'gap'] as const;

/** Padding and gap belong to the pressable row inside the glass, so the whole button stays tappable. */
function splitPadding(style: ViewStyle) {
  const outer: Record<string, unknown> = { ...style };
  const inner: Record<string, unknown> = {};
  for (const k of PADDING_KEYS) {
    if (k in outer) {
      inner[k] = outer[k];
      delete outer[k];
    }
  }
  return { outer: outer as ViewStyle, inner: inner as ViewStyle };
}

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

  const { outer, inner } = splitPadding(
    StyleSheet.flatten([styles.button, compact && styles.compact, style]) as ViewStyle,
  );

  // The key action is gold-tinted Liquid Glass: it lenses what is behind it and stretches under the finger.
  return (
    // Interactivity is fixed when the glass mounts, so it stays on; a disabled button just ignores the press.
    // Glass doesn't take opacity well, so a disabled button fades its tint and label instead.
    <GlassSurface
      interactive
      tint={disabled ? GOLD_GLASS_OFF : GOLD_GLASS}
      style={[outer, !liquid && styles.fallback, !liquid && disabled && styles.disabled]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled, busy: loading }}
        disabled={disabled || loading}
        onPress={() => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          onPress();
        }}
        style={({ pressed }) => [
          styles.row,
          inner,
          layout === 'center' ? styles.center : styles.between,
          !liquid && pressed && styles.pressed,
        ]}
      >
        {layout === 'between' ? <View style={styles.slot}>{lead}</View> : lead}
        <Text style={[styles.label, liquid && disabled && styles.labelOff]}>{label}</Text>
        {layout === 'between' ? <View style={styles.slot}>{trail}</View> : trail}
      </Pressable>
    </GlassSurface>
  );
}

const styles = StyleSheet.create({
  button: {
    alignSelf: 'stretch',
    height: 50,
    borderRadius: 25,
    paddingHorizontal: 26,
    gap: 10,
  },
  row: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  /** Before iOS 26: a solid champagne pill in place of the glass. */
  fallback: {
    borderWidth: 0,
    backgroundImage: 'linear-gradient(180deg, #E6DEC0, #CFC59C)',
    boxShadow: '0 8px 24px rgba(0,0,0,0.35), inset 0 1px 0 rgba(255,255,255,0.7)',
  },
  between: { justifyContent: 'space-between' },
  center: { justifyContent: 'center' },
  compact: { alignSelf: 'center', paddingLeft: 7, paddingRight: 22, gap: 12 },
  pressed: { opacity: 0.85 },
  disabled: { opacity: 0.45 },
  labelOff: { color: 'rgba(18,17,16,0.55)' },
  slot: { width: 20, height: 20, alignItems: 'center', justifyContent: 'center' },
  label: {
    fontFamily: fonts.bold,
    fontSize: 15.5,
    letterSpacing: tracking(-0.5, 17),
    color: colors.ink,
  },
});
