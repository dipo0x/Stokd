import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Ambient } from '@/components/Ambient';
import { LogoMark } from '@/components/LogoMark';
import { useT } from '@/lib/i18n';
import { ease, useKeyframes } from '@/motion';
import { colors, fonts, tracking } from '@/theme';

export function Splash() {
  const t = useT();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  const markOpacity = useKeyframes([[0, 0], [0.5, 1]], true);
  const markScale = useKeyframes([[0, 0.7], [0.8, 1, ease.outBack]], true);
  const wordOpacity = useKeyframes([[0.35, 0], [0.95, 1]], true);
  const wordY = useKeyframes([[0.35, 14], [0.95, 0]], true);

  const markStyle = useAnimatedStyle(() => ({
    opacity: markOpacity.value,
    transform: [{ scale: markScale.value }],
  }));
  const wordStyle = useAnimatedStyle(() => ({
    opacity: wordOpacity.value,
    transform: [{ translateY: wordY.value }],
  }));

  return (
    <View style={styles.root}>
      <Ambient
        glows={[
          { x: -20, y: height / 2 - 246, width: 420, height: 420, color: 'rgba(90,76,66,0.5)', blur: 140 },
        ]}
      />
      <View style={styles.center}>
        <Animated.View style={markStyle}>
          <LogoMark size={96} />
        </Animated.View>
        <Animated.Text style={[styles.wordmark, wordStyle]}>stokd</Animated.Text>
      </View>
      <Text style={[styles.footer, { bottom: insets.bottom + 6 }]}>{t('onboarding.splash.builtOnBase')}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { ...StyleSheet.absoluteFill, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 18 },
  wordmark: {
    fontFamily: fonts.extrabold,
    fontSize: 44,
    letterSpacing: tracking(-5, 44),
    color: colors.fg,
  },
  footer: {
    position: 'absolute',
    alignSelf: 'center',
    fontFamily: fonts.semibold,
    fontSize: 13,
    letterSpacing: tracking(2, 13),
    color: colors.dim,
  },
});
