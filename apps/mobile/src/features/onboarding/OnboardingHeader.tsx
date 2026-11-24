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

/**
 * Which pill is lit. Steps are 1 email, 2 profile, 3 recovery phrase (in place of the profile), 4 passkey;
 * the passkey comes first when sign-up starts with it, last otherwise.
 */
function dotFor(step: number, passkeyFirst?: boolean) {
  if (step === 3) return passkeyFirst ? 2 : 1;
  if (passkeyFirst) return step === 4 ? 1 : step + 1;
  return step === 4 ? 3 : step;
}

/** Back button and progress pills, shared by the sign-up steps. */
export function OnboardingHeader({ step, onBack, passkeyFirst }: { step: number; onBack: () => void; passkeyFirst?: boolean }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.row, { top: insets.top + 8 }]}>
      <GlassIconButton icon="chevronLeft" accessibilityLabel={t('common.back')} onPress={onBack} />
      <View style={styles.dots}>
        {Array.from({ length: STEPS }, (_, i) => (
          <Dot key={i} active={i === dotFor(step, passkeyFirst)} />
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
