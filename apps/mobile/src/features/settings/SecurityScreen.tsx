import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ScreenHeader } from '@/components/ScreenHeader';
import {
  ApiError,
  fetchAntiPhishingCode,
  fetchSecurityEvents,
  fetchSessions,
  lockAccount,
  setAntiPhishingCode,
  signOut,
  signOutSession,
  type SecurityEvent,
  type SignedInSession,
} from '@/lib/api';
import { t as tr, useLocale, useT, type Key } from '@/lib/i18n';
import { colors, fonts } from '@/theme';

const CODE = /^[A-Za-z0-9]{4,20}$/;
const KINDS = new Set([
  'sign_in',
  'signed_out_everywhere',
  'session_signed_out',
  'account_locked',
  'session_stolen',
  'pin_set',
  'pin_changed',
  'pin_tries_reset',
  'solana_linked',
  'solana_changed',
  'agent_connected',
  'agent_disconnected',
  'portfolio_private',
  'portfolio_public',
  'anti_phishing_set',
  'anti_phishing_removed',
]);

const eventLabel = (e: SecurityEvent) => {
  const label = KINDS.has(e.kind) ? tr(`security.event.${e.kind}` as Key) : tr('security.event.other');
  return e.detail ? `${label}: ${e.detail}` : label;
};

/**
 * Settings > Account security, the way exchanges do it: Lock my account in one tap, the anti-phishing code every
 * Stokd email carries, every signed-in device (each can be signed out), and the account activity log. Security
 * alerts (push) open here.
 */
export function SecurityScreen() {
  const t = useT();
  const locale = useLocale();
  const insets = useSafeAreaInsets();
  const [sessions, setSessions] = useState<SignedInSession[] | null>(null);
  const [events, setEvents] = useState<SecurityEvent[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [code, setCode] = useState<string | null | undefined>(undefined);
  const [draft, setDraft] = useState('');
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const regions = new Intl.DisplayNames([locale], { type: 'region' });
  const place = (c: string | null) => {
    if (!c) return null;
    try {
      return regions.of(c) ?? c;
    } catch {
      return c;
    }
  };
  const when = (iso: string) => new Date(iso).toLocaleString(locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

  const load = useCallback(async () => {
    try {
      const [s, e, c] = await Promise.all([fetchSessions(), fetchSecurityEvents(), fetchAntiPhishingCode()]);
      setSessions(s.sessions);
      setEvents(e.events);
      setNext(e.next);
      setCode(c.code);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(load, 0);
    return () => clearTimeout(first);
  }, [load]);

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const more = async () => {
    if (!next) return;
    setBusy('more');
    try {
      const page = await fetchSecurityEvents(next);
      setEvents((old) => [...(old ?? []), ...page.events]);
      setNext(page.next);
    } catch {
      // The button stays; try again.
    } finally {
      setBusy(null);
    }
  };

  const leave = async () => {
    await signOut();
    router.dismissAll();
    router.replace('/');
  };

  const lock = () =>
    Alert.alert(tr('security.lock.confirmTitle'), tr('security.lock.confirmBody'), [
      { text: tr('common.cancel'), style: 'cancel' },
      {
        text: tr('security.lock.cta'),
        style: 'destructive',
        onPress: async () => {
          setBusy('lock');
          try {
            await lockAccount();
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            await leave();
          } catch (err) {
            setBusy(null);
            Alert.alert(tr('security.lock'), err instanceof ApiError && err.status ? err.message : tr('security.lock.failed'));
          }
        },
      },
    ]);

  const out = async (s: SignedInSession) => {
    if (s.current) return leave();
    setBusy(s.id);
    try {
      await signOutSession(s.id);
      await load();
    } finally {
      setBusy(null);
    }
  };

  const saveCode = async (value: string | null) => {
    if (value !== null && !CODE.test(value)) return setNote({ ok: false, text: tr('security.phish.bad') });
    setBusy('code');
    setNote(null);
    try {
      const r = await setAntiPhishingCode(value);
      setCode(r.code);
      setDraft('');
      setNote(value ? { ok: true, text: tr('security.phish.saved') } : null);
      void load();
    } catch (err) {
      setNote({ ok: false, text: err instanceof ApiError ? err.message : tr('security.loadFailed') });
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.root}>
      <ScreenHeader title={t('security.title')} />
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: insets.bottom + 32 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.mute} />}
      >
        <View style={[styles.card, styles.danger]}>
          <Text style={styles.title}>{t('security.lock')}</Text>
          <Text style={styles.note}>{t('security.lock.note')}</Text>
          <Pressable accessibilityRole="button" onPress={lock} disabled={busy === 'lock'} style={({ pressed }) => [styles.dangerButton, pressed && { opacity: 0.8 }]}>
            {busy === 'lock' ? <ActivityIndicator color={colors.fg} /> : <Text style={styles.dangerText}>{t('security.lock.cta')}</Text>}
          </Pressable>
        </View>

        {failed && <Text style={[styles.note, { color: colors.down, marginTop: 16 }]}>{t('security.loadFailed')}</Text>}

        <View style={styles.card}>
          <View style={styles.headRow}>
            <Text style={styles.title}>{t('security.phish')}</Text>
            <Text style={styles.value}>{code === undefined ? ' ' : code ?? t('security.phish.none')}</Text>
          </View>
          <Text style={styles.note}>{t('security.phish.note')}</Text>
          <View style={styles.inputRow}>
            <TextInput
              value={draft}
              onChangeText={setDraft}
              placeholder={t('security.phish.placeholder')}
              placeholderTextColor={colors.dim}
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              maxLength={20}
              style={styles.input}
              accessibilityLabel={t('security.phish')}
              onSubmitEditing={() => void saveCode(draft.trim())}
            />
            <Pressable accessibilityRole="button" onPress={() => void saveCode(draft.trim())} disabled={!draft.trim() || busy === 'code'} style={styles.chip}>
              <Text style={styles.chipText}>{t('security.phish.save')}</Text>
            </Pressable>
          </View>
          {code ? (
            <Text accessibilityRole="button" onPress={() => void saveCode(null)} style={styles.link}>
              {t('security.phish.remove')}
            </Text>
          ) : null}
          {note && <Text style={[styles.note, { color: note.ok ? colors.up : colors.down }]}>{note.text}</Text>}
        </View>

        <View style={styles.card}>
          <Text style={styles.title}>{t('security.devices')}</Text>
          <Text style={styles.note}>{t('security.devices.note')}</Text>
          {sessions === null ? (
            <ActivityIndicator color={colors.mute} style={{ marginTop: 14 }} />
          ) : (
            sessions.map((s, i) => (
              <View key={s.id} style={[styles.item, i === sessions.length - 1 && { borderBottomWidth: 0 }]}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.itemTitle}>
                    {s.device ?? t('security.devices.unknown')}
                    {place(s.country) ? ` · ${place(s.country)}` : ''}
                  </Text>
                  <Text style={styles.itemNote}>
                    {s.current ? `${t('security.devices.this')} · ` : ''}
                    {t('security.devices.meta', { signedIn: when(s.signedInAt), active: when(s.lastActiveAt) })}
                  </Text>
                </View>
                <Pressable accessibilityRole="button" onPress={() => void out(s)} disabled={busy === s.id} style={styles.chip}>
                  <Text style={styles.chipText}>{t('security.devices.signOut')}</Text>
                </Pressable>
              </View>
            ))
          )}
        </View>

        <View style={styles.card}>
          <Text style={styles.title}>{t('security.activity')}</Text>
          <Text style={styles.note}>{t('security.activity.note')}</Text>
          {events === null ? (
            <ActivityIndicator color={colors.mute} style={{ marginTop: 14 }} />
          ) : events.length === 0 ? (
            <Text style={[styles.note, { marginTop: 12 }]}>{t('security.activity.empty')}</Text>
          ) : (
            events.map((e, i) => (
              <View key={e.id} style={[styles.item, i === events.length - 1 && !next && { borderBottomWidth: 0 }]}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.itemTitle}>{eventLabel(e)}</Text>
                  <Text style={styles.itemNote}>{[when(e.createdAt), e.device, place(e.country)].filter(Boolean).join(' · ')}</Text>
                </View>
              </View>
            ))
          )}
          {next && (
            <Text accessibilityRole="button" onPress={() => void more()} style={styles.link}>
              {busy === 'more' ? '…' : t('security.activity.more')}
            </Text>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  card: { marginTop: 16, padding: 16, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.12)' },
  danger: { borderColor: `${colors.down}66` },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  title: { fontFamily: fonts.semibold, fontSize: 16, color: colors.fg },
  value: { fontFamily: fonts.semibold, fontSize: 15, color: colors.fg, letterSpacing: 1 },
  note: { marginTop: 6, fontFamily: fonts.medium, fontSize: 13.5, lineHeight: 19, color: colors.mute },
  dangerButton: { marginTop: 14, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: `${colors.down}26` },
  dangerText: { fontFamily: fonts.semibold, fontSize: 15, color: colors.down },
  inputRow: { marginTop: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  input: { flex: 1, height: 46, paddingHorizontal: 14, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.06)', fontFamily: fonts.semibold, fontSize: 15, color: colors.fg },
  chip: { paddingHorizontal: 14, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  chipText: { fontFamily: fonts.semibold, fontSize: 13.5, color: colors.fg },
  link: { marginTop: 12, fontFamily: fonts.semibold, fontSize: 14, color: colors.mute },
  item: { paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.1)' },
  itemTitle: { fontFamily: fonts.semibold, fontSize: 14.5, color: colors.fg },
  itemNote: { marginTop: 3, fontFamily: fonts.medium, fontSize: 12.5, color: colors.mute },
});
