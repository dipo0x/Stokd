import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PrimaryButton } from '@/components/PrimaryButton';
import { colors, fonts, tracking } from '@/theme';

import { HEADER_HEIGHT } from './OnboardingHeader';

type Props = {
  active: boolean;
  /** Emails the code. */
  onSendCode: (email: string) => Promise<void>;
  /** Checks the code and signs in. */
  onVerify: (email: string, code: string) => Promise<void>;
  error?: string | null;
};

/** Sign in with an email and a one-time code. Once per device; after that it's Face ID. */
export function EmailLogin({ active, onSendCode, onVerify, error }: Props) {
  const insets = useSafeAreaInsets();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const validEmail = /^\S+@\S+\.\S+$/.test(email.trim());

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setProblem(null);
    try {
      await fn();
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <View style={[styles.root, { paddingTop: insets.top + 8 + HEADER_HEIGHT + 24, paddingBottom: insets.bottom + 12 }]}>
        <Text style={styles.title}>{sent ? 'Check your\nemail.' : 'Sign in with\nyour email.'}</Text>
        <Text style={styles.body}>
          {sent ? `We sent a 6-digit code to ${email.trim()}.` : 'No password. We’ll email you a code, once. After that, just Face ID.'}
        </Text>

        <View style={styles.field}>
          {sent ? (
            <TextInput
              key="code"
              value={code}
              onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))}
              placeholder="000000"
              placeholderTextColor={colors.dim}
              keyboardType="number-pad"
              textContentType="oneTimeCode"
              autoComplete="one-time-code"
              autoFocus={active}
              style={[styles.input, styles.codeInput]}
            />
          ) : (
            <TextInput
              key="email"
              value={email}
              onChangeText={setEmail}
              placeholder="you@email.com"
              placeholderTextColor={colors.dim}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              textContentType="emailAddress"
              autoComplete="email"
              style={styles.input}
            />
          )}
        </View>

        <View style={styles.actions}>
          {(problem || error) && <Text style={styles.error}>{problem ?? error}</Text>}
          {sent ? (
            <>
              <PrimaryButton layout="center" label="Verify and continue" loading={busy} disabled={code.length < 6} onPress={() => run(() => onVerify(email, code))} />
              <Text
                accessibilityRole="button"
                onPress={() => {
                  setSent(false);
                  setCode('');
                  setProblem(null);
                }}
                style={styles.link}
              >
                Use a different email
              </Text>
            </>
          ) : (
            <PrimaryButton
              layout="center"
              label="Send code"
              loading={busy}
              disabled={!validEmail}
              onPress={() =>
                run(async () => {
                  await onSendCode(email);
                  setSent(true);
                })
              }
            />
          )}
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: 20, gap: 14 },
  title: { fontFamily: fonts.extrabold, fontSize: 40, lineHeight: 40 * 1.05, letterSpacing: tracking(-4, 40), color: colors.fg },
  body: { fontFamily: fonts.medium, fontSize: 16, lineHeight: 16 * 1.45, color: colors.body },
  field: { marginTop: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.3)' },
  input: { height: 54, fontFamily: fonts.semibold, fontSize: 20, color: colors.fg },
  codeInput: { fontFamily: fonts.extrabold, fontSize: 30, letterSpacing: 8 },
  actions: { marginTop: 'auto', gap: 14, alignItems: 'stretch' },
  error: { textAlign: 'center', fontFamily: fonts.semibold, fontSize: 14, color: colors.down },
  link: { textAlign: 'center', fontFamily: fonts.semibold, fontSize: 14.5, color: colors.mute, paddingVertical: 6 },
});
