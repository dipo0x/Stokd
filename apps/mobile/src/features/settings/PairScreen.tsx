/**
 * Opened by the QR on the Stokd website (stokd://pair?id=…), scanned with the iPhone Camera. Shows which
 * browser is asking, and lets it in as this account after Face ID, or turns it away.
 *
 * Only someone at that computer started this, so the screen says plainly what approving does: the
 * browser gets this account (to look, not to trade; trades stay on this phone).
 */
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassSurface } from '@/components/Glass';
import { Icon } from '@/components/Icon';
import { PrimaryButton } from '@/components/PrimaryButton';
import { ScreenHeader } from '@/components/ScreenHeader';
import { ApiError, approvePairing, declinePairing, fetchPairing, hasSession } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { confirmOwner } from '@/lib/unlock';
import { colors, fonts } from '@/theme';

type State =
  | { kind: 'loading' }
  | { kind: 'ask'; device: string }
  | { kind: 'done' }
  | { kind: 'declined' }
  | { kind: 'signedOut' }
  | { kind: 'error'; message: string };

const close = () => (router.canGoBack() ? router.back() : router.replace('/home'));

export function PairScreen() {
  const t = useT();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      if (!id) return setState({ kind: 'error', message: t('pair.expired') });
      if (!(await hasSession())) return setState({ kind: 'signedOut' });
      try {
        const p = await fetchPairing(id);
        setState({ kind: 'ask', device: p.device });
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return setState({ kind: 'signedOut' });
        setState({ kind: 'error', message: err instanceof ApiError && err.code === 'pairing_expired' ? t('pair.expired') : err instanceof Error ? err.message : t('pair.expired') });
      }
    })();
  }, [id, t]);

  const approve = async () => {
    if (!id || busy) return;
    if (!(await confirmOwner(t('pair.faceIdReason')))) return;
    setBusy(true);
    try {
      await approvePairing(id);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setState({ kind: 'done' });
    } catch (err) {
      setState({ kind: 'error', message: err instanceof ApiError && err.code === 'pairing_expired' ? t('pair.expired') : err instanceof Error ? err.message : t('pair.expired') });
    } finally {
      setBusy(false);
    }
  };

  const decline = async () => {
    if (!id || busy) return;
    setBusy(true);
    await declinePairing(id).catch(() => {});
    setBusy(false);
    setState({ kind: 'declined' });
  };

  return (
    <View style={styles.screen}>
      <ScreenHeader close onBack={close} />
      <View style={styles.body}>
        <GlassSurface style={styles.badge}>
          <Icon name={state.kind === 'done' ? 'check' : 'globe'} size={30} color={state.kind === 'done' ? colors.up : colors.fg} strokeWidth={1.8} />
        </GlassSurface>

        {state.kind === 'loading' && <ActivityIndicator color={colors.mute} style={{ marginTop: 28 }} />}

        {state.kind === 'ask' && (
          <>
            <Text style={styles.title}>{t('pair.title')}</Text>
            <View style={styles.device}>
              <Text style={styles.deviceText}>{state.device}</Text>
            </View>
            <Text style={styles.note}>{t('pair.note')}</Text>
            <Text style={styles.warn}>{t('pair.warn')}</Text>
          </>
        )}
        {state.kind === 'done' && (
          <>
            <Text style={styles.title}>{t('pair.done')}</Text>
            <Text style={styles.note}>{t('pair.doneNote')}</Text>
          </>
        )}
        {state.kind === 'declined' && <Text style={styles.title}>{t('pair.declined')}</Text>}
        {state.kind === 'signedOut' && (
          <>
            <Text style={styles.title}>{t('pair.signedOut')}</Text>
            <Text style={styles.note}>{t('pair.signedOutNote')}</Text>
          </>
        )}
        {state.kind === 'error' && (
          <>
            <Text style={styles.title}>{t('pair.errorTitle')}</Text>
            <Text style={styles.note}>{state.message}</Text>
          </>
        )}
      </View>

      <View style={[styles.actions, { paddingBottom: insets.bottom + 16 }]}>
        {state.kind === 'ask' ? (
          <>
            <PrimaryButton
              label={t('pair.approve')}
              layout="center"
              leading={<Icon name="faceId" size={22} color={colors.ink} strokeWidth={1.8} />}
              loading={busy}
              disabled={busy}
              onPress={approve}
            />
            <Pressable onPress={decline} disabled={busy} style={styles.secondary} accessibilityRole="button">
              <Text style={styles.secondaryText}>{t('pair.decline')}</Text>
            </Pressable>
          </>
        ) : state.kind !== 'loading' ? (
          <PrimaryButton label={t('common.close')} layout="center" onPress={close} />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  body: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, gap: 14 },
  badge: { width: 72, height: 72, borderRadius: 24, alignItems: 'center', justifyContent: 'center', marginBottom: 10 },
  title: { fontFamily: fonts.bold, fontSize: 24, letterSpacing: -0.4, color: colors.fg, textAlign: 'center' },
  device: { paddingHorizontal: 16, paddingVertical: 9, borderRadius: 99, backgroundColor: colors.card2 },
  deviceText: { fontFamily: fonts.semibold, fontSize: 15, color: colors.fg },
  note: { fontFamily: fonts.medium, fontSize: 14.5, lineHeight: 21, color: colors.body, textAlign: 'center' },
  warn: { fontFamily: fonts.medium, fontSize: 13, lineHeight: 19, color: colors.mute, textAlign: 'center', marginTop: 6 },
  actions: { paddingHorizontal: 20, gap: 6 },
  secondary: { height: 50, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { fontFamily: fonts.semibold, fontSize: 15, color: colors.mute },
});
