import { BlurView } from 'expo-blur';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { Pressable, StyleSheet, View } from 'react-native';

import { colors } from '@/theme';

import { Icon, type IconName } from './Icon';

type Props = {
  icon: IconName;
  onPress: () => void;
  accessibilityLabel: string;
  size?: number;
  color?: string;
  strokeWidth?: number;
  filled?: boolean;
};

// Real iOS 26 Liquid Glass when the system has it, a frosted blur everywhere else.
const liquid = isLiquidGlassAvailable();

/**
 * Round icon button. On iOS 26 it is a native glass view that lenses what's behind it and
 * stretches and brightens under your finger, like the system's own buttons.
 */
export function GlassIconButton({ icon, onPress, accessibilityLabel, size = 46, color = colors.fg, strokeWidth, filled }: Props) {
  const shape = { width: size, height: size, borderRadius: size / 2 };
  const glyph = <Icon name={icon} size={Math.round(size * 0.48)} color={color} strokeWidth={strokeWidth} filled={filled} />;

  if (liquid) {
    return (
      <GlassView glassEffectStyle="regular" colorScheme="dark" isInteractive style={shape}>
        <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} hitSlop={8} onPress={onPress} style={[styles.fill, shape]}>
          {glyph}
        </Pressable>
      </GlassView>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [styles.button, shape, pressed && { opacity: 0.7 }]}
    >
      <BlurView intensity={24} tint="dark" style={StyleSheet.absoluteFill} />
      <View>{glyph}</View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { alignItems: 'center', justifyContent: 'center' },
  button: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.16)',
  },
});
