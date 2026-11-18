import * as Clipboard from 'expo-clipboard';
import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { unlockWithBiometrics } from '@/lib/unlock';
import { recoveryPhrase } from '@/lib/wallet';
import { colors, fonts, tracking } from '@/theme';

/** The 12 words behind the wallet, shown only after Face ID. Whoever has them can empty the wallet. */
export function RecoveryPhrase({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const [words, setWords] = useState<string[] | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!visible) {
      setWords(null);
      setCopied(false);
      return;
    }
    let live = true;
    (async () => {
      if (!(await unlockWithBiometrics())) return onClose();
      const phrase = await recoveryPhrase().catch(() => null);
      if (live) setWords(phrase ? phrase.split(' ') : null);
    })();
    return () => {
      live = false;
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
      <View style={[styles.sheet, { paddingBottom: insets.bottom + 18 }]}>
        <Text style={styles.title}>Recovery phrase</Text>
        <Text style={styles.sub}>Write these 12 words down and keep them somewhere safe. They are the only way to get your wallet back on a new phone. Never share them with anyone.</Text>
        <View style={styles.grid}>
          {words?.map((w, i) => (
            <View key={i} style={styles.word}>
              <Text style={styles.n}>{i + 1}</Text>
              <Text style={styles.w}>{w}</Text>
            </View>
          ))}
        </View>
        <Pressable accessibilityRole="button" onPress={copy} style={styles.ghost}>
          <Text style={styles.ghostText}>{copied ? 'Copied' : 'Copy'}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={onClose} style={styles.done}>
          <Text style={styles.doneText}>Done</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: { padding: 22, gap: 14, borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: '#161514' },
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
