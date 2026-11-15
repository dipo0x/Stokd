import { BlurView } from 'expo-blur';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import * as Haptics from 'expo-haptics';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon, type IconName } from '@/components/Icon';
import { colors, fonts } from '@/theme';

const liquid = isLiquidGlassAvailable();

/** A pill button made of glass: native Liquid Glass on iOS 26, frosted blur elsewhere. */
export function GlassPill({ label, icon, onPress, height = 40 }: { label: string; icon?: IconName; onPress: () => void; height?: number }) {
  const shape = { height, borderRadius: height / 2 };
  const content = (
    <>
      {icon && <Icon name={icon} size={16} color={colors.fg} strokeWidth={2.2} />}
      <Text style={styles.text}>{label}</Text>
    </>
  );
  const press = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onPress();
  };

  if (liquid) {
    return (
      <GlassView glassEffectStyle="regular" colorScheme="dark" isInteractive style={shape}>
        <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={press} style={[styles.fill, shape]}>
          {content}
        </Pressable>
      </GlassView>
    );
  }
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={press} style={({ pressed }) => [styles.fallback, shape, pressed && { opacity: 0.75 }]}>
      <BlurView intensity={30} tint="dark" style={StyleSheet.absoluteFill} />
      <View style={styles.fill}>{content}</View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 16 },
  fallback: {
    overflow: 'hidden',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  text: { fontFamily: fonts.bold, fontSize: 14, color: colors.fg },
});
