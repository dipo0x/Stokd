import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PrimaryButton } from '@/components/PrimaryButton';
import { useT } from '@/lib/i18n';
import { cleanPhrase } from '@/lib/wallet';
import { colors, fonts, tracking } from '@/theme';

type Props = { active: boolean; onRestore: (phrase: string) => Promise<void> };

/** New phone: the 12 words that bring the wallet back. Only reached after the email code was confirmed. */
export function RestorePhrase({ active, onRestore }: Props) {
  const tr = useT();
  const insets = useSafeAreaInsets();
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!active) {
      input.current?.blur();
      return;
    }
    const t = setTimeout(() => input.current?.focus(), 350);
    return () => clearTimeout(t);
  }, [active]);

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onRestore(text);
      setText('');
    } catch (e) {
      setError(e instanceof Error ? e.message : tr('onboarding.somethingWrong'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }} pointerEvents={active ? 'auto' : 'none'}>
      <View style={[styles.root, { paddingTop: insets.top + 90, paddingBottom: insets.bottom + 16 }]}>
        <Text style={styles.title}>{tr('onboarding.restore.title')}</Text>
        <Text style={styles.sub}>{tr('onboarding.restore.body')}</Text>
        <TextInput
          ref={input}
          value={text}
          onChangeText={setText}
          multiline
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          secureTextEntry={false}
          placeholder={tr('onboarding.restore.placeholder')}
          placeholderTextColor={colors.mute}
          style={styles.input}
        />
        {error && <Text style={styles.error}>{error}</Text>}
        <View style={{ flex: 1 }} />
        <PrimaryButton layout="center" label={busy ? tr('onboarding.restore.restoring') : tr('onboarding.restore.button')} disabled={!cleanPhrase(text) || busy} loading={busy} onPress={submit} />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: 20, gap: 12 },
  title: { fontFamily: fonts.extrabold, fontSize: 28, letterSpacing: tracking(-3, 28), color: colors.fg },
  sub: { fontFamily: fonts.medium, fontSize: 15, color: colors.body, marginBottom: 12 },
  input: { minHeight: 140, borderRadius: 18, padding: 16, paddingTop: 16, textAlignVertical: 'top', fontFamily: fonts.bold, fontSize: 18, lineHeight: 26, color: colors.fg, backgroundColor: 'rgba(255,255,255,0.06)' },
  error: { fontFamily: fonts.medium, fontSize: 14, color: '#FF8A80' },
});
