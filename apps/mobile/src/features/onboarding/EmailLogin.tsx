import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { Easing, FadeInRight, FadeOutLeft } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PrimaryButton } from '@/components/PrimaryButton';
import { colors, fonts, tracking } from '@/theme';

type Props = {
  active: boolean;
  onSendCode: (email: string) => Promise<void>;
  onVerify: (email: string, code: string) => Promise<void>;
};

/** Secondary sign-in: an emailed six-digit code. The passkey on the Welcome screen is the main way in. */
export function EmailLogin({ active, onSendCode, onVerify }: Props) {
  const insets = useSafeAreaInsets();
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (job: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await job();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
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
    const t = setTimeout(() => input.current?.focus(), 350);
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
          <Text style={styles.title}>{sent ? 'Enter your code' : 'Sign in with email'}</Text>
          <Text style={styles.sub}>{sent ? `We sent a 6-digit code to ${email.trim()}.` : 'We’ll email you a one-time code.'}</Text>
          {sent ? (
            <TextInput
              key="code"
              value={code}
              onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))}
              keyboardType="number-pad"
              textContentType="oneTimeCode"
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
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              ref={input}
              returnKeyType="send"
              onSubmitEditing={() => valid && run(async () => { await onSendCode(email); setSent(true); })}
              placeholder="you@email.com"
              placeholderTextColor={colors.mute}
              style={styles.input}
            />
          )}
        </Animated.View>
        {error && <Text style={styles.error}>{error}</Text>}
        <View style={{ flex: 1 }} />
        <PrimaryButton
          layout="center"
          label={busy ? (sent ? 'Verifying…' : 'Sending…') : sent ? 'Verify' : 'Send code'}
          disabled={!valid || busy}
          loading={busy}
          onPress={() =>
            run(async () => {
              if (sent) await onVerify(email, code);
              else {
                await onSendCode(email);
                setSent(true);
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
  error: { fontFamily: fonts.medium, fontSize: 14, color: '#FF8A80' },
});
