import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, AppState, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassChip } from '@/components/Glass';
import { ScreenHeader } from '@/components/ScreenHeader';
import { API_URL } from '@/lib/api';
import { useLocale, useT, type Key } from '@/lib/i18n';
import { colors, fonts } from '@/theme';

type Status = 'pass' | 'warn' | 'fail' | 'off';
type Check = { id: string; name: string; about: string; status: Status; value: string; critical: boolean };
type Report = { status: 'up' | 'degraded' | 'down'; checkedAt: string; chainId: number; checks: Check[] };

const EVERY_MS = 2 * 60_000;
const TONE: Record<Status, string> = { pass: colors.up, warn: '#FFC857', fail: colors.down, off: colors.dim };
const HEADLINE: Record<Report['status'] | 'checking' | 'unreachable', { key: Key; tone: Status }> = {
  checking: { key: 'status.checking', tone: 'off' },
  up: { key: 'status.up', tone: 'pass' },
  degraded: { key: 'status.degraded', tone: 'warn' },
  down: { key: 'status.down', tone: 'fail' },
  unreachable: { key: 'status.unreachable', tone: 'fail' },
};

/** The same health report as the website's status page: every dependency, as it really is right now. */
export function StatusScreen() {
  const t = useT();
  const locale = useLocale();
  const insets = useSafeAreaInsets();
  const [report, setReport] = useState<Report | null>(null);
  const [state, setState] = useState<'checking' | 'ok' | 'unreachable'>('checking');
  const [busy, setBusy] = useState(false);

  // Only async work happens here, so calling it from an effect never sets state synchronously.
  const load = useCallback(async () => {
    try {
      // A 503 still carries the report: it means a critical check is failing.
      const res = await fetch(`${API_URL}/v1/health`, { headers: { accept: 'application/json' } });
      const json = (await res.json().catch(() => null)) as Report | null;
      if (!json || !Array.isArray(json.checks) || !['up', 'degraded', 'down'].includes(json.status)) throw new Error('not a health report');
      setReport(json);
      setState('ok');
    } catch {
      setState('unreachable');
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(load, 0);
    const timer = setInterval(() => AppState.currentState === 'active' && void load(), EVERY_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [load]);

  const checkNow = () => {
    Haptics.selectionAsync();
    setBusy(true);
    void load().finally(() => setBusy(false));
  };

  const head = HEADLINE[report ? report.status : state === 'unreachable' ? 'unreachable' : 'checking'];
  const checked = report ? new Date(report.checkedAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : null;

  return (
    <View style={styles.root}>
      <ScreenHeader title={t('status.title')} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: insets.bottom + 32 }} showsVerticalScrollIndicator={false}>
        <View style={[styles.summary, { borderColor: `${TONE[head.tone]}55` }]}>
          <View style={[styles.dot, { backgroundColor: TONE[head.tone] }]} />
          <Text style={styles.summaryText}>{t(head.key)}</Text>
        </View>
        <Text style={styles.note}>{t('status.note')}</Text>
        <View style={styles.metaRow}>
          <Text style={styles.meta}>{checked ? t('status.lastChecked', { time: checked }) : ''}</Text>
          <GlassChip
            height={34}
            label={busy ? t('status.checking') : t('status.checkNow')}
            onPress={busy ? undefined : checkNow}
          />
        </View>

        <View style={styles.list}>
          {!report && state === 'checking' && <ActivityIndicator color={colors.mute} style={{ marginTop: 24 }} />}
          {(report?.checks ?? []).map((c, i, all) => (
            <View key={c.id} style={[styles.row, i === all.length - 1 && { borderBottomWidth: 0 }]}>
              <View style={{ flex: 1 }}>
                <View style={styles.nameRow}>
                  <Text style={styles.name}>{c.name}</Text>
                  {c.critical && <Text style={styles.critical}>{t('status.critical')}</Text>}
                </View>
                <Text style={styles.about}>{c.about}</Text>
              </View>
              <View style={styles.state}>
                <Text style={[styles.pill, { color: TONE[c.status], backgroundColor: `${TONE[c.status]}22` }]}>{c.status}</Text>
                <Text style={styles.value} numberOfLines={2}>
                  {c.value}
                </Text>
              </View>
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  summary: { marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 18, borderRadius: 20, borderWidth: 1, backgroundColor: colors.card },
  dot: { width: 12, height: 12, borderRadius: 6 },
  summaryText: { flex: 1, fontFamily: fonts.extrabold, fontSize: 18, color: colors.fg },
  note: { marginTop: 12, fontFamily: fonts.medium, fontSize: 13.5, lineHeight: 20, color: colors.mute },
  metaRow: { marginTop: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  meta: { flex: 1, fontFamily: fonts.medium, fontSize: 12.5, color: colors.dim },
  list: { marginTop: 18, paddingHorizontal: 16, borderRadius: 20, backgroundColor: colors.card },
  row: { flexDirection: 'row', gap: 14, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.1)' },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  name: { fontFamily: fonts.bold, fontSize: 15, color: colors.fg },
  critical: { fontFamily: fonts.bold, fontSize: 10.5, color: colors.goldSoft, textTransform: 'uppercase', letterSpacing: 0.6 },
  about: { marginTop: 3, fontFamily: fonts.medium, fontSize: 12.5, lineHeight: 18, color: colors.mute },
  state: { alignItems: 'flex-end', maxWidth: '38%', gap: 4 },
  pill: { overflow: 'hidden', paddingHorizontal: 9, paddingVertical: 3, borderRadius: 10, fontFamily: fonts.bold, fontSize: 12, textTransform: 'uppercase' },
  value: { textAlign: 'right', fontFamily: fonts.medium, fontSize: 11.5, color: colors.dim },
});
