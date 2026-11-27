import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassSurface, SHEET_GLASS } from '@/components/Glass';
import { sessionAddress } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { addWallet, cleanPhrase } from '@/lib/wallet';
import { colors, fonts, tracking } from '@/theme';

/**
 * Puts the wallet on a phone that signed in without it (a new phone, with a passkey or email). Browsing works
 * without it; this is only needed to buy or sell. The words must be this account's own wallet.
 */
export function AddWallet({ visible, onClose, onAdded }: { visible: boolean; onClose: () => void; onAdded: () => void }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setText('');
    setError(null);
    onClose();
  };

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await addWallet(text, await sessionAddress());
      setText('');
      onAdded();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('onboarding.somethingWrong'));
    } finally {
      setBusy(false);
    }
  };

  const ready = !!cleanPhrase(text) && !busy;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <Pressable style={styles.scrim} onPress={close} />
        <GlassSurface tint={SHEET_GLASS} style={[styles.sheet, { paddingBottom: insets.bottom + 18 }]}>
          <Text style={styles.title}>{t('settings.addWallet')}</Text>
          <Text style={styles.sub}>{t('settings.addWallet.body')}</Text>
          <TextInput
            value={text}
            onChangeText={setText}
            multiline
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            placeholder={t('onboarding.restore.placeholder')}
            placeholderTextColor={colors.mute}
            style={styles.input}
          />
          {error && <Text style={styles.error}>{error}</Text>}
          <Pressable accessibilityRole="button" disabled={!ready} onPress={submit} style={[styles.done, !ready && { opacity: 0.45 }]}>
            <Text style={styles.doneText}>{busy ? t('settings.addWallet.adding') : t('settings.addWallet.button')}</Text>
          </Pressable>
        </GlassSurface>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: { padding: 22, gap: 14, borderTopLeftRadius: 28, borderTopRightRadius: 28 },
  title: { fontFamily: fonts.extrabold, fontSize: 22, letterSpacing: tracking(-2, 22), color: colors.fg },
  sub: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, color: colors.mute },
  input: { minHeight: 120, borderRadius: 18, padding: 16, textAlignVertical: 'top', fontFamily: fonts.bold, fontSize: 17, lineHeight: 24, color: colors.fg, backgroundColor: 'rgba(255,255,255,0.06)' },
  error: { fontFamily: fonts.medium, fontSize: 14, color: '#FF8A80' },
  done: { height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.goldSoft },
  doneText: { fontFamily: fonts.bold, fontSize: 16, color: colors.ink },
});
