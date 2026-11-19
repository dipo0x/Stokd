import * as Clipboard from 'expo-clipboard';
import * as ScreenCapture from 'expo-screen-capture';
import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useT } from '@/lib/i18n';
import { t as tr } from '@/lib/i18n';
import { confirmOwner } from '@/lib/unlock';
import { recoveryPhrase } from '@/lib/wallet';
import { colors, fonts, tracking } from '@/theme';
import { GlassSurface, SHEET_GLASS } from '@/components/Glass';

const CAPTURE_KEY = 'recovery-phrase';

/**
 * The 12 words behind the wallet. Whoever has them can empty the wallet, so they open only after Face ID (or the
 * phone passcode), and while they are on screen the app blocks screenshots and screen recording and blurs itself in
 * the app switcher.
 */
export function RecoveryPhrase({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const [words, setWords] = useState<string[] | null>(null);
  const [copied, setCopied] = useState(false);

  // Hidden: forget the words straight away (while rendering, so they never outlive the sheet).
  if (!visible && (words !== null || copied)) {
    setWords(null);
    setCopied(false);
  }

  useEffect(() => {
    if (!visible) return;
    let live = true;
    (async () => {
      if (!(await confirmOwner(tr('settings.phrase.prompt')))) return onClose();
      // Block capture before the words reach the screen.
      await ScreenCapture.preventScreenCaptureAsync(CAPTURE_KEY).catch(() => {});
      await ScreenCapture.enableAppSwitcherProtectionAsync(0.9).catch(() => {});
      const phrase = await recoveryPhrase().catch(() => null);
      if (live) setWords(phrase ? phrase.split(' ') : null);
    })();
    return () => {
      live = false;
      void ScreenCapture.allowScreenCaptureAsync(CAPTURE_KEY).catch(() => {});
      void ScreenCapture.disableAppSwitcherProtectionAsync().catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const copy = async () => {
    if (!words) return;
    await Clipboard.setStringAsync(words.join(' '));
    setCopied(true);
    // Clear it from the clipboard after a minute: a recovery phrase should not sit there.
    setTimeout(() => void Clipboard.setStringAsync(''), 60_000);
  };

  return (
    <Modal visible={visible && words !== null} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} />
      <GlassSurface tint={SHEET_GLASS} style={[styles.sheet, { paddingBottom: insets.bottom + 18 }]}>
        <Text style={styles.title}>{t('settings.phrase')}</Text>
        <Text style={styles.sub}>{t('settings.phrase.body')}</Text>
        <View style={styles.grid}>
          {words?.map((w, i) => (
            <View key={i} style={styles.word}>
              <Text style={styles.n}>{i + 1}</Text>
              <Text style={styles.w}>{w}</Text>
            </View>
          ))}
        </View>
        <Pressable accessibilityRole="button" onPress={copy} style={styles.ghost}>
          <Text style={styles.ghostText}>{copied ? t('settings.phrase.copied') : t('settings.phrase.copy')}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={onClose} style={styles.done}>
          <Text style={styles.doneText}>{t('settings.done')}</Text>
        </Pressable>
      </GlassSurface>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: { padding: 22, gap: 14, borderTopLeftRadius: 28, borderTopRightRadius: 28 },
  title: { fontFamily: fonts.extrabold, fontSize: 22, letterSpacing: tracking(-2, 22), color: colors.fg },
  sub: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, color: colors.mute },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  word: { width: '31.5%', height: 44, paddingHorizontal: 12, borderRadius: 14, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(255,255,255,0.06)' },
  n: { width: 16, fontFamily: fonts.medium, fontSize: 12, color: colors.mute },
  w: { fontFamily: fonts.bold, fontSize: 15, color: colors.fg },
  ghost: { height: 48, alignItems: 'center', justifyContent: 'center' },
  ghostText: { fontFamily: fonts.semibold, fontSize: 15, color: colors.subtle },
  done: { height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.goldSoft },
  doneText: { fontFamily: fonts.bold, fontSize: 16, color: colors.ink },
});
