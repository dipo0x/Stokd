import { BlurView } from 'expo-blur';
import { GlassContainer, GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import * as Haptics from 'expo-haptics';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type ColorValue, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';

import { colors, fonts } from '@/theme';

/** True on iOS 26 and later, where the system draws real Liquid Glass. */
export const liquid = isLiquidGlassAvailable();

/** Champagne tint for the one key action on a screen (Apple's prominent glass, in Stokd's gold). */
export const GOLD_GLASS = 'rgba(217,208,174,0.92)';
/** Light tint for a selected chip or tab: reads like the old cream pill, but it is glass. */
export const SELECTED_GLASS = 'rgba(237,235,230,0.9)';
/** Dark tint for sheets, so their text stays readable over whatever is behind them. */
export const SHEET_GLASS = 'rgba(12,11,10,0.55)';

type SurfaceProps = {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  tint?: ColorValue;
  /** Stretches and brightens under the finger, like the system's own controls. */
  interactive?: boolean;
  /** `clear` lets more of the background through; for controls floating over imagery. */
  variant?: 'regular' | 'clear';
  /** Blur strength when there is no Liquid Glass (before iOS 26). */
  fallbackIntensity?: number;
};

/**
 * A glass surface: native Liquid Glass on iOS 26, a frosted blur with a hairline edge everywhere else.
 * Give it a size and a border radius through `style`; children sit on top of the glass.
 */
export function GlassSurface({ children, style, tint, interactive, variant = 'regular', fallbackIntensity = 30 }: SurfaceProps) {
  if (liquid) {
    return (
      <GlassView glassEffectStyle={variant} colorScheme="dark" tintColor={tint} isInteractive={interactive} style={style}>
        {children}
      </GlassView>
    );
  }
  return (
    <View style={[styles.fallback, tint ? { backgroundColor: 'transparent' } : null, style]}>
      <BlurView intensity={fallbackIntensity} tint="dark" style={StyleSheet.absoluteFill} />
      {tint && <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: tint }]} />}
      {children}
    </View>
  );
}

/** Lets neighbouring glass pieces melt into each other when they come close (iOS 26), a plain row otherwise. */
export function GlassGroup({ children, style, spacing = 10 }: { children: ReactNode; style?: StyleProp<ViewStyle>; spacing?: number }) {
  if (liquid) {
    return (
      <GlassContainer spacing={spacing} style={style}>
        {children}
      </GlassContainer>
    );
  }
  return <View style={style}>{children}</View>;
}

type ChipProps = {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  height?: number;
  /** Stretch to share a row equally with its siblings. */
  flex?: boolean;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  leading?: ReactNode;
  accessibilityLabel?: string;
};

/** A selectable glass chip: clear glass when off, light tinted glass with dark text when on. */
export function GlassChip({ label, selected, onPress, height = 40, flex, style, textStyle, leading, accessibilityLabel }: ChipProps) {
  const shape: ViewStyle = { height, borderRadius: height / 2 };
  return (
    <GlassSurface interactive={!!onPress} tint={selected ? SELECTED_GLASS : undefined} style={[shape, flex && { flex: 1 }, style]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? label}
        accessibilityState={{ selected: !!selected }}
        disabled={!onPress}
        onPress={() => {
          Haptics.selectionAsync();
          onPress?.();
        }}
        style={[styles.chip, shape]}
      >
        {leading}
        <Text style={[styles.chipText, { color: selected ? colors.ink : colors.fg }, textStyle]} numberOfLines={1}>
          {label}
        </Text>
      </Pressable>
    </GlassSurface>
  );
}

const styles = StyleSheet.create({
  fallback: {
    overflow: 'hidden',
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  chip: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 18 },
  chipText: { fontFamily: fonts.bold, fontSize: 14 },
});
