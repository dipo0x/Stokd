import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassIconButton } from '@/components/GlassIconButton';
import { useT } from '@/lib/i18n';
import { ease } from '@/motion';
import { colors } from '@/theme';

export const HEADER_HEIGHT = 46;

/** Email, profile, passkey (the dot before them is Welcome). */
const STEPS = 4;

function Dot({ active }: { active: boolean }) {
  const style = useAnimatedStyle(() => ({
    width: withTiming(active ? 24 : 7, { duration: 450, easing: ease.out }),
    backgroundColor: withTiming(active ? colors.goldSoft : 'rgba(255,255,255,0.16)', {
      duration: 450,
      easing: ease.out,
    }),
  }));
  return <Animated.View style={[styles.dot, style]} />;
}

/** Back button and progress pills, shared by the sign-up steps. */
export function OnboardingHeader({ step, onBack }: { step: number; onBack: () => void }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.row, { top: insets.top + 8 }]}>
      <GlassIconButton icon="chevronLeft" accessibilityLabel={t('common.back')} onPress={onBack} />
      <View style={styles.dots}>
        {Array.from({ length: STEPS }, (_, i) => (
          <Dot key={i} active={i === (step === 3 ? 1 : step === 4 ? 3 : step)} />
        ))}
      </View>
      <View style={styles.spacer} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    position: 'absolute',
    left: 20,
    right: 20,
    height: HEADER_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dots: { flexDirection: 'row', gap: 6 },
  dot: { height: 7, borderRadius: 4 },
  spacer: { width: HEADER_HEIGHT },
});
