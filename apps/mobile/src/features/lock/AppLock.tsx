/**
 * The lock screen you see when you come back to Stokd: Face ID pops up on its own, and the 4-digit PIN on the
 * keypad is the fallback. Also where the PIN is made: the first time the lock shows (after Face ID or the
 * phone passcode proves it's you) and from Settings → Change PIN.
 *
 * A native Modal, so it sits above sheets that are already open (Settings, Ask) as well as the tabs.
 */
import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useState } from 'react';
import { Animated, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassSurface } from '@/components/Glass';
import { Icon } from '@/components/Icon';
import type { User } from '@/lib/api';
import { unlockApp, useLockMode } from '@/lib/appLock';
import { getCached } from '@/lib/cache';
import { useT } from '@/lib/i18n';
import { checkPin, hasPin, MAX_TRIES, PIN_LENGTH, pinTries, resetPinTries, setPin } from '@/lib/pin';
import { biometricOnly, confirmOwner, passkeyEnabled } from '@/lib/unlock';
import { colors, fonts, tracking } from '@/theme';

/** What the screen is doing right now. */
type Step =
  | { kind: 'loading' }
  | { kind: 'enter' }
  | { kind: 'noPin' }
  | { kind: 'tooMany' }
  | { kind: 'create' }
  | { kind: 'confirm'; first: string };

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'bio', '0', 'del'] as const;

export function AppLock() {
  const lock = useLockMode();
  const visible = lock.kind !== 'open';
  return (
    <Modal visible={visible} animationType="none" transparent statusBarTranslucent>
      {visible ? <LockScreen setupOnly={lock.kind === 'setup'} cancellable={lock.kind === 'setup' && lock.cancellable} /> : null}
    </Modal>
  );
}

function LockScreen({ setupOnly, cancellable }: { setupOnly: boolean; cancellable: boolean }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState<Step>(setupOnly ? { kind: 'create' } : { kind: 'loading' });
  const [digits, setDigits] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [bio, setBio] = useState(false);
  const [busy, setBusy] = useState(false);
  const [shake] = useState(() => new Animated.Value(0));
  const handle = getCached<User>('me')?.handle;

  const wobble = useCallback(() => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    shake.setValue(0);
    Animated.sequence(
      [10, -10, 7, -7, 3, 0].map((x) => Animated.timing(shake, { toValue: x, duration: 55, useNativeDriver: true })),
    ).start();
  }, [shake]);

  const faceId = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    const r = await biometricOnly(t('lock.faceIdReason'));
    setBusy(false);
    if (r === 'ok') {
      await resetPinTries();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      unlockApp();
    } else if (r === 'unavailable') setBio(false);
  }, [busy, t]);

  // Which screen, and Face ID straight away when it's on.
  useEffect(() => {
    if (setupOnly) return;
    (async () => {
      const [pin, tries, on] = await Promise.all([hasPin(), pinTries(), passkeyEnabled()]);
      if (!pin) return setStep({ kind: 'noPin' });
      if (tries >= MAX_TRIES) return setStep({ kind: 'tooMany' });
      setStep({ kind: 'enter' });
      setBio(on);
      if (on) void faceId();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setupOnly]);

  /** Face ID or the phone passcode, then a new PIN. For "no PIN yet", "forgot" and "too many tries". */
  const proveThenCreate = async () => {
    if (busy) return;
    setBusy(true);
    const ok = await confirmOwner(t('lock.ownerReason'));
    setBusy(false);
    if (!ok) return;
    await resetPinTries();
    setError(null);
    setDigits('');
    setStep({ kind: 'create' });
  };

  const done = async (pin: string) => {
    if (step.kind === 'enter') {
      const r = await checkPin(pin);
      if (r === 'ok') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        return unlockApp();
      }
      wobble();
      setDigits('');
      if (r === 'locked') return setStep({ kind: 'tooMany' });
      const left = MAX_TRIES - (await pinTries());
      setError(t('lock.wrong', { n: left }));
    } else if (step.kind === 'create') {
      setDigits('');
      setError(null);
      setStep({ kind: 'confirm', first: pin });
    } else if (step.kind === 'confirm') {
      if (pin !== step.first) {
        wobble();
        setDigits('');
        setError(t('lock.mismatch'));
        return setStep({ kind: 'create' });
      }
      await setPin(pin);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      unlockApp();
    }
  };

  const press = (k: (typeof KEYS)[number]) => {
    if (k === 'bio') return void faceId();
    Haptics.selectionAsync();
    if (k === 'del') return setDigits((d) => d.slice(0, -1));
    if (digits.length >= PIN_LENGTH) return;
    const next = digits + k;
    setDigits(next);
    if (next.length === PIN_LENGTH) setTimeout(() => void done(next), 90);
  };

  const keypad = step.kind === 'enter' || step.kind === 'create' || step.kind === 'confirm';
  const title =
    step.kind === 'create' ? t('lock.createTitle') : step.kind === 'confirm' ? t('lock.confirmTitle') : step.kind === 'tooMany' ? t('lock.tooManyTitle') : t('lock.title');
  const sub =
    step.kind === 'enter'
      ? handle
        ? t('lock.enterNamed', { name: `@${handle}` })
        : t('lock.enter')
      : step.kind === 'create'
        ? t('lock.createSub')
        : step.kind === 'confirm'
          ? t('lock.confirmSub')
          : step.kind === 'noPin'
            ? t('lock.noPinSub')
            : step.kind === 'tooMany'
              ? t('lock.tooManySub')
              : '';

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 56, paddingBottom: insets.bottom + 12 }]}>
      <View style={styles.head}>
        <GlassSurface style={styles.badge}>
          <Icon name="lock" size={26} color={colors.fg} strokeWidth={1.6} />
        </GlassSurface>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.sub}>{sub}</Text>
      </View>

      {keypad ? (
        <>
          <View style={styles.middle}>
            <Animated.View style={[styles.dots, { transform: [{ translateX: shake }] }]} accessibilityLabel={t('lock.dots', { n: digits.length, total: PIN_LENGTH })}>
              {Array.from({ length: PIN_LENGTH }, (_, i) => (
                <View key={i} style={[styles.dot, i < digits.length && styles.dotOn]} />
              ))}
            </Animated.View>
            <Text style={styles.error}>{error ?? ' '}</Text>
          </View>

          <View style={styles.pad}>
            {KEYS.map((k) => {
              const hidden = k === 'bio' && !(step.kind === 'enter' && bio);
              return (
                <Pressable
                  key={k}
                  disabled={hidden}
                  onPress={() => press(k)}
                  accessibilityRole="button"
                  accessibilityLabel={k === 'bio' ? t('lock.useFaceId') : k === 'del' ? t('lock.delete') : k}
                  style={({ pressed }) => [styles.key, pressed && !hidden && styles.keyPressed]}
                >
                  {k === 'bio' ? (
                    hidden ? null : <Icon name="faceId" size={28} color={colors.fg} strokeWidth={1.5} />
                  ) : k === 'del' ? (
                    <Icon name="backspace" size={26} color={colors.fg} strokeWidth={1.5} />
                  ) : (
                    <Text style={styles.keyText}>{k}</Text>
                  )}
                </Pressable>
              );
            })}
          </View>

          <View style={styles.foot}>
            {step.kind === 'enter' ? (
              <Text style={styles.link} onPress={proveThenCreate} accessibilityRole="button">
                {t('lock.forgot')}
              </Text>
            ) : cancellable ? (
              <Text style={styles.link} onPress={unlockApp} accessibilityRole="button">
                {t('common.cancel')}
              </Text>
            ) : null}
          </View>
        </>
      ) : step.kind === 'noPin' || step.kind === 'tooMany' ? (
        <View style={styles.cta}>
          <Pressable onPress={proveThenCreate} disabled={busy} accessibilityRole="button" style={({ pressed }) => [styles.button, pressed && { opacity: 0.85 }]}>
            <Icon name="faceId" size={20} color={colors.ink} strokeWidth={1.7} />
            <Text style={styles.buttonText}>{step.kind === 'noPin' ? t('lock.setUp') : t('lock.reset')}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  head: { alignItems: 'center', paddingHorizontal: 32 },
  badge: { width: 68, height: 68, borderRadius: 34, alignItems: 'center', justifyContent: 'center' },
  title: { marginTop: 22, fontFamily: fonts.semibold, fontSize: 28, letterSpacing: tracking(-2, 28), color: colors.fg, textAlign: 'center' },
  sub: { marginTop: 8, fontFamily: fonts.medium, fontSize: 15, lineHeight: 21, color: colors.mute, textAlign: 'center' },

  middle: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  dots: { flexDirection: 'row', gap: 22 },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 1.5, borderColor: colors.dim },
  dotOn: { backgroundColor: colors.fg, borderColor: colors.fg },
  error: { marginTop: 18, fontFamily: fonts.medium, fontSize: 13.5, color: colors.down, textAlign: 'center' },

  pad: {
    marginHorizontal: 28,
    paddingVertical: 10,
    borderRadius: 32,
    backgroundColor: colors.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.08)',
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  key: { width: '33.333%', height: 70, alignItems: 'center', justifyContent: 'center', borderRadius: 24 },
  keyPressed: { backgroundColor: 'rgba(255,255,255,0.06)' },
  keyText: { fontFamily: fonts.medium, fontSize: 30, color: colors.fg, fontVariant: ['tabular-nums'] },

  foot: { height: 52, alignItems: 'center', justifyContent: 'center' },
  link: { fontFamily: fonts.medium, fontSize: 14.5, color: colors.mute, padding: 10 },

  cta: { flex: 1, justifyContent: 'flex-end', paddingHorizontal: 20, paddingBottom: 12 },
  button: { height: 56, borderRadius: 28, backgroundColor: '#F2F0EB', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  buttonText: { fontFamily: fonts.semibold, fontSize: 16, color: colors.ink },
});
