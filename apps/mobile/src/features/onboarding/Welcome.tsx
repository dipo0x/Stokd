import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GradientText } from '@/components/GradientText';
import { Icon } from '@/components/Icon';
import { PrimaryButton } from '@/components/PrimaryButton';
import { useT } from '@/lib/i18n';
import { useKeyframes } from '@/motion';
import { colors, fonts, tracking } from '@/theme';

import { HeroArt } from './HeroArt';

type Props = {
  active: boolean;
  onContinue: () => void;
  /** Secondary: sign in with an emailed code instead. */
  onEmail?: () => void;
  busy?: boolean;
  error?: string | null;
};

function useRiseIn(start: number, end: number, active: boolean) {
  const opacity = useKeyframes([[start, 0], [end, 1]], active);
  const y = useKeyframes([[start, 26], [end, 0]], active);
  return useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: y.value }],
  }));
}

export function Welcome({ active, onContinue, onEmail, busy, error }: Props) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const copyStyle = useRiseIn(0.6, 1.3, active);
  const actionsStyle = useRiseIn(0.9, 1.6, active);

  return (
    <View style={styles.root}>
      <HeroArt active={active} top={insets.top - 14} />
      <View style={[styles.content, { paddingBottom: insets.bottom + 6 }]}>
        <Animated.View style={[styles.copy, copyStyle]}>
          <View>
            <Text style={styles.headline}>{t('onboarding.welcome.headline1')}</Text>
            <View style={styles.row}>
              <Text style={styles.headline}>{t('onboarding.welcome.headline2')}</Text>
              <GradientText style={styles.headline} gradient="linear-gradient(90deg, #EFE7CC, #B8AE7E)">
                {t('onboarding.welcome.headline3')}
              </GradientText>
            </View>
          </View>
          <Text style={styles.body}>{t('onboarding.welcome.body')}</Text>
        </Animated.View>

        <Animated.View style={[styles.actions, actionsStyle]}>
          <PrimaryButton
            compact
            layout="center"
            style={{ minWidth: 300, height: 62, borderRadius: 31, paddingHorizontal: 28 }}
            label={t('onboarding.welcome.passkey')}
            loading={busy}
            onPress={onContinue}
            trailing={<Icon name="arrowRight" size={18} color={colors.ink} />}
          />
          {error && <Text style={styles.error}>{error}</Text>}
          {onEmail && (
            <Pressable accessibilityRole="button" hitSlop={10} onPress={onEmail} style={styles.signIn}>
              <Text style={styles.secondary}>{t('onboarding.welcome.continueEmail')}</Text>
            </Pressable>
          )}
        </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { flex: 1, justifyContent: 'flex-end', paddingHorizontal: 20, gap: 46 },
  copy: { gap: 14 },
  row: { flexDirection: 'row' },
  headline: {
    fontFamily: fonts.extrabold,
    fontSize: 46,
    lineHeight: 46 * 1.02,
    letterSpacing: tracking(-4.5, 46),
    color: colors.fg,
  },
  body: {
    fontFamily: fonts.medium,
    fontSize: 17,
    lineHeight: 17 * 1.45,
    letterSpacing: tracking(-0.5, 17),
    color: colors.body,
  },
  actions: { gap: 18, alignItems: 'center' },
  hint: {
    fontFamily: fonts.medium,
    fontSize: 13,
    lineHeight: 13 * 1.4,
    textAlign: 'center',
    color: colors.subtle,
    paddingHorizontal: 12,
  },
  signIn: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  error: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.down,
    textAlign: 'center',
  },
  secondary: {
    fontFamily: fonts.semibold,
    fontSize: 16,
    letterSpacing: tracking(-0.5, 16),
    color: colors.subtle,
  },
});
