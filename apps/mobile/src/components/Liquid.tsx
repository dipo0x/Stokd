import * as Haptics from 'expo-haptics';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import { GOLD_GLASS, GlassSurface, liquid } from './Glass';

type Props = {
  onPress?: () => void;
  children?: ReactNode;
  /** Size, shape and layout. */
  style?: StyleProp<ViewStyle>;
  /** `solid` is a flat coloured pill, `glass` a faint translucent one, `ghost` has no background. */
  variant?: 'glass' | 'solid' | 'ghost';
  tint?: string;
  /** For `solid`, the first colour is the fill. */
  gradient?: [string, string];
  halo?: string;
  disabled?: boolean;
  accessibilityLabel?: string;
  haptic?: 'light' | 'medium' | 'none';
  squash?: number;
  hitSlop?: number;
};

/**
 * A button. `glass` and `solid` are Liquid Glass on iOS 26 (`solid` is glass tinted with its colour, the
 * way Apple draws a prominent action), stretching under the finger; before iOS 26 they are flat fills that
 * dim while pressed. `ghost` has no background.
 */
export function Liquid({ onPress, children, style, variant = 'glass', tint, gradient, disabled, accessibilityLabel, haptic = 'light', hitSlop = 6 }: Props) {
  const press = () => {
    if (haptic !== 'none') Haptics.impactAsync(haptic === 'medium' ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light);
    onPress?.();
  };

  if (variant !== 'ghost' && liquid) {
    const glassTint = variant === 'solid' ? (gradient?.[0] ?? GOLD_GLASS) : tint;
    return (
      <GlassSurface interactive={!!onPress} tint={glassTint} style={[styles.base, style]}>
        {children}
        {/* Laid over the content so the button's own layout (padding, rows) stays exactly as styled. */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel}
          accessibilityState={{ disabled: !!disabled }}
          disabled={disabled || !onPress}
          hitSlop={hitSlop}
          onPress={press}
          style={StyleSheet.absoluteFill}
        />
      </GlassSurface>
    );
  }

  const fill =
    variant === 'solid' ? gradient?.[0] ?? '#EDEBE6' : variant === 'ghost' ? 'transparent' : (tint ?? 'rgba(255,255,255,0.08)');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      hitSlop={hitSlop}
      onPress={press}
      style={({ pressed }) => [styles.base, { backgroundColor: fill }, style, pressed && { opacity: 0.7 }, disabled && { opacity: 0.4 }]}
    >
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { alignItems: 'center', justifyContent: 'center', flexDirection: 'row' },
});
