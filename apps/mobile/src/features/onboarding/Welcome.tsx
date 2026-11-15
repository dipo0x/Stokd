import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GradientText } from '@/components/GradientText';
import { Icon } from '@/components/Icon';
import { PrimaryButton } from '@/components/PrimaryButton';
import { useKeyframes } from '@/motion';
import { colors, fonts, tracking } from '@/theme';

import { HeroArt } from './HeroArt';

type Props = {
  active: boolean;
  onContinue: () => void;
  /** Signs in with an existing passkey. */
  onSignIn: () => void;
  signingIn?: boolean;
  error?: string | null;
  /** Replaces "I already have an account", e.g. when a remembered session only needs Face ID. */
  signInLabel?: string;
};

function useRiseIn(start: number, end: number, active: boolean) {
  const opacity = useKeyframes([[start, 0], [end, 1]], active);
  const y = useKeyframes([[start, 26], [end, 0]], active);
  return useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: y.value }],
  }));
}

export function Welcome({ active, onContinue, onSignIn, signingIn, error, signInLabel }: Props) {
  const insets = useSafeAreaInsets();
  const copyStyle = useRiseIn(0.6, 1.3, active);
  const actionsStyle = useRiseIn(0.9, 1.6, active);

  return (
    <View style={styles.root}>
      <HeroArt active={active} top={insets.top - 14} />
      <View style={[styles.content, { paddingBottom: insets.bottom + 6 }]}>
        <Animated.View style={[styles.copy, copyStyle]}>
          <View>
            <Text style={styles.headline}>Buy stocks with</Text>
            <View style={styles.row}>
              <Text style={styles.headline}>{'your '}</Text>
              <GradientText style={styles.headline} gradient="linear-gradient(90deg, #EFE7CC, #B8AE7E)">
                people.
              </GradientText>
            </View>
          </View>
          <Text style={styles.body}>Tokenized stocks, bought together, held in your own wallet.</Text>
        </Animated.View>

        <Animated.View style={[styles.actions, actionsStyle]}>
          <PrimaryButton
            compact
            layout="center"
            label="Continue with email"
            onPress={onContinue}
            leading={
              <View style={styles.keyDisc}>
                <Icon name="key" size={19} color={colors.goldSoft} />
              </View>
            }
            trailing={<Icon name="arrowRight" size={18} color={colors.ink} />}
          />
          {error && <Text style={styles.error}>{error}</Text>}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ busy: signingIn }}
            disabled={signingIn}
            hitSlop={10}
            onPress={onSignIn}
            style={styles.signIn}
          >
            {signingIn && <ActivityIndicator size="small" color={colors.subtle} />}
            <Text style={styles.secondary}>{signingIn ? 'Signing in' : (signInLabel ?? 'I already have an account')}</Text>
          </Pressable>
          {!signInLabel && (
            <Text style={styles.hint}>Coinbase may open twice the first time: once to connect, once to confirm. After that, just Face ID.</Text>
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
  keyDisc: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundImage: 'linear-gradient(180deg, #2A2724, #121110)',
    boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.12)',
  },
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
