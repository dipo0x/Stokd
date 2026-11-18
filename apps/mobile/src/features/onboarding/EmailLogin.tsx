import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Pressable, Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { Easing, FadeInRight, FadeOutLeft } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PrimaryButton } from '@/components/PrimaryButton';
import { useT } from '@/lib/i18n';
import { colors, fonts, tracking } from '@/theme';

const RESEND_AFTER = 60;

type Props = {
  active: boolean;
  onSendCode: (email: string) => Promise<void>;
  onVerify: (email: string, code: string) => Promise<void>;
  title?: string;
};

/** Email is required: Stokd emails a six-digit code and the account only goes ahead once it is entered. */
export function EmailLogin({ active, onSendCode, onVerify, title }: Props) {
  const tr = useT();
  const insets = useSafeAreaInsets();
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Seconds until a new code can be asked for. */
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const resend = () =>
    run(async () => {
      await onSendCode(email);
      setCode('');
      submitted.current = '';
      setWait(RESEND_AFTER);
    });

  const run = async (job: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await job();
    } catch (e) {
      setError(e instanceof Error ? e.message : tr('onboarding.somethingWrong'));
    } finally {
      setBusy(false);
    }
  };

  // This screen is mounted behind the others, so only raise the keyboard once it is the one showing
  // (and again when it flips from the email box to the code box).
  useEffect(() => {
    if (!active) {
      input.current?.blur();
      return;
    }
    const t = setTimeout(() => !input.current?.isFocused() && input.current?.focus(), 350);
    return () => clearTimeout(t);
  }, [active, sent]);

  // The number pad has no Enter key, so verify by itself on the sixth digit (once per typed code).
  const submitted = useRef('');
  useEffect(() => {
    if (!sent || busy || code.length !== 6 || submitted.current === code) return;
    submitted.current = code;
    void run(() => onVerify(email, code));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, sent, busy]);

  const valid = sent ? code.trim().length === 6 : /\S+@\S+\.\S+/.test(email.trim());

  return (
    // The avoider owns its own bottom padding while the keyboard is up, so the spacing lives on an inner view.
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={{ flex: 1 }}
      pointerEvents={active ? 'auto' : 'none'}>
      <View style={[styles.root, { paddingTop: insets.top + 90, paddingBottom: insets.bottom + 16 }]}>
        {/* Swapping the email page for the code page: the old one slides away softly, the new one eases in after it. */}
        <Animated.View
          key={sent ? 'code' : 'email'}
          entering={FadeInRight.delay(170).duration(520).easing(Easing.out(Easing.cubic))}
          exiting={FadeOutLeft.duration(260).easing(Easing.in(Easing.quad))}
          style={styles.page}>
          <Text style={styles.title}>{sent ? tr('onboarding.email.codeTitle') : (title ?? tr('onboarding.email.title'))}</Text>
          <Text style={styles.sub}>{sent ? tr('onboarding.email.sentTo', { email: email.trim() }) : tr('onboarding.email.willSend')}</Text>
          {sent ? (
            <TextInput
              key="code"
              value={code}
              // A pasted email body or "Your code is 123456" still works: take the first six-digit run.
              onChangeText={(t) => setCode(t.match(/\d{6}/)?.[0] ?? t.replace(/\D/g, '').slice(0, 6))}
              keyboardType="number-pad"
              textContentType="oneTimeCode"
              autoComplete="one-time-code"
              autoCorrect={false}
              ref={input}
              autoFocus
              placeholder="000000"
              placeholderTextColor={colors.mute}
              style={styles.input}
            />
          ) : (
            <TextInput
              key="email"
              value={email}
              onChangeText={(t) => setEmail(t.replace(/\s/g, ''))}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              ref={input}
              returnKeyType="send"
              onSubmitEditing={() => valid && run(async () => { await onSendCode(email); setSent(true); setWait(RESEND_AFTER); })}
              placeholder={tr('onboarding.email.placeholder')}
              placeholderTextColor={colors.mute}
              style={styles.input}
            />
          )}
        </Animated.View>
        {error && <Text style={styles.error}>{error}</Text>}
        {sent && (
          <View style={styles.resendRow}>
            {wait > 0 ? (
              <Text style={styles.resendWait}>
                {tr('onboarding.email.resendIn', { time: `${Math.floor(wait / 60)}:${String(wait % 60).padStart(2, '0')}` })}
              </Text>
            ) : (
              <Pressable accessibilityRole="button" hitSlop={10} disabled={busy} onPress={resend}>
                <Text style={styles.resend}>{tr('onboarding.email.resend')}</Text>
              </Pressable>
            )}
          </View>
        )}
        <View style={{ flex: 1 }} />
        <PrimaryButton
          layout="center"
          label={
            busy
              ? sent
                ? tr('onboarding.email.verifying')
                : tr('onboarding.email.sending')
              : sent
                ? tr('onboarding.email.verify')
                : tr('onboarding.email.send')
          }
          disabled={!valid || busy}
          loading={busy}
          onPress={() =>
            run(async () => {
              if (sent) await onVerify(email, code);
              else {
                await onSendCode(email);
                setSent(true);
                setWait(RESEND_AFTER);
              }
            })
          }
        />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: 20, gap: 12 },
  page: { gap: 12 },
  title: { fontFamily: fonts.extrabold, fontSize: 28, letterSpacing: tracking(-3, 28), color: colors.fg },
  sub: { fontFamily: fonts.medium, fontSize: 15, color: colors.body, marginBottom: 12 },
  input: { height: 56, borderRadius: 18, paddingHorizontal: 16, fontFamily: fonts.bold, fontSize: 18, color: colors.fg, backgroundColor: 'rgba(255,255,255,0.06)' },
  resendRow: { marginTop: 4 },
  resendWait: { fontFamily: fonts.medium, fontSize: 14, color: colors.mute },
  resend: { fontFamily: fonts.bold, fontSize: 14, color: colors.goldSoft },
  error: { fontFamily: fonts.medium, fontSize: 14, color: '#FF8A80' },
});
