import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { PrimaryButton } from '@/components/PrimaryButton';
import { useT } from '@/lib/i18n';
import { useKeyframes } from '@/motion';
import { colors, fonts, tracking } from '@/theme';

import { MemberCard } from './MemberCard';

type Props = {
  active: boolean;
  handle: string;
  /** True when this build and phone can make a real passkey; otherwise the button turns on Face ID unlock. */
  supported: boolean;
  /** Makes the passkey (or turns on Face ID). Resolves true when it worked, false when the person cancelled. */
  onCreate: () => Promise<boolean>;
  onSkip: () => void;
};

/**
 * The last onboarding step: the member card, whose back is the passkey, and one button that has the
 * system sheet save it to iCloud Keychain with Face ID.
 */
export function PasskeyStep({ active, handle, supported, onCreate, onSkip }: Props) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const opacity = useKeyframes([[0.5, 0], [1.1, 1]], active);
  const y = useKeyframes([[0.5, 20], [1.1, 0]], active);
  const copyStyle = useAnimatedStyle(() => ({ opacity: opacity.value, transform: [{ translateY: y.value }] }));

  const create = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (await onCreate()) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : t('onboarding.passkey.failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top + 40, paddingBottom: insets.bottom + 16 }]} pointerEvents={active ? 'auto' : 'none'}>
      <MemberCard active={active} handle={handle} />

      <Animated.View style={[styles.copy, copyStyle]}>
        <Text style={styles.title}>{t('onboarding.passkey.stepTitle')}</Text>
        <Text style={styles.body}>{t(supported ? 'onboarding.passkey.stepBody' : 'onboarding.passkey.stepBodyFaceId')}</Text>
        {error && <Text style={styles.error}>{error}</Text>}
      </Animated.View>

      <View style={{ flex: 1 }} />

      <Animated.View style={[styles.actions, copyStyle]}>
        <PrimaryButton
          layout="center"
          label={busy ? t('onboarding.passkey.saving') : t(supported ? 'onboarding.passkey.create' : 'onboarding.passkey.useFaceId')}
          loading={busy}
          disabled={busy}
          onPress={create}
          leading={<Icon name="faceId" size={20} color={colors.ink} strokeWidth={1.8} />}
        />
        <Pressable accessibilityRole="button" hitSlop={10} onPress={onSkip} disabled={busy} style={styles.skip}>
          <Text style={styles.skipText}>{t('onboarding.passkey.notNow')}</Text>
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: 20 },
  copy: { gap: 10, marginTop: 28 },
  title: { fontFamily: fonts.extrabold, fontSize: 28, letterSpacing: tracking(-3, 28), color: colors.fg },
  body: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 15 * 1.45, color: colors.body },
  error: { fontFamily: fonts.semibold, fontSize: 14, color: colors.down },
  actions: { gap: 18, alignItems: 'center' },
  skip: { paddingVertical: 4 },
  skipText: { fontFamily: fonts.semibold, fontSize: 16, letterSpacing: tracking(-0.5, 16), color: colors.subtle },
});
