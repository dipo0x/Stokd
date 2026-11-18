import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { PrimaryButton } from '@/components/PrimaryButton';
import { ScreenHeader } from '@/components/ScreenHeader';
import { ApiError, emailStatement } from '@/lib/api';
import { localMoney } from '@/lib/currency';
import { useT } from '@/lib/i18n';
import { useViewNetwork } from '@/lib/network';
import { colors, fonts, tracking } from '@/theme';

import { CATEGORIES, flow, monthKey, monthName } from './shared';
import { useActivity } from './useActivity';

type Period = { id: string; label: string; from?: number; to?: number };

const startOfMonth = (y: number, m: number) => new Date(y, m, 1).getTime();

/** Choose a period, what to include and where to send it; the statement arrives as an email with a spreadsheet attached. */
export function StatementScreen() {
  const t = useT();
  const insets = useSafeAreaInsets();
  const network = useViewNetwork();
  const { items: all } = useActivity();

  const periods = useMemo<Period[]>(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    return [
      { id: 'this', label: t('activity.statement.thisMonth'), from: startOfMonth(y, m) },
      { id: 'last', label: t('activity.statement.lastMonth'), from: startOfMonth(y, m - 1), to: startOfMonth(y, m) - 1 },
      { id: '3m', label: t('activity.statement.last3'), from: startOfMonth(y, m - 2) },
      { id: 'year', label: t('activity.statement.thisYear'), from: startOfMonth(y, 0) },
      { id: 'all', label: t('activity.allTime') },
    ];
  }, [t]);

  const monthPeriods = useMemo<Period[]>(
    () =>
      [...new Set((all ?? []).map((i) => monthKey(i.at)))]
        .sort()
        .reverse()
        .map((k) => {
          const [yy, mm] = k.split('-').map(Number);
          return { id: k, label: monthName(k), from: startOfMonth(yy!, mm! - 1), to: startOfMonth(yy!, mm!) - 1 };
        }),
    [all],
  );

  const [periodId, setPeriodId] = useState('this');
  const [categoryId, setCategoryId] = useState('all');
  const [other, setOther] = useState(false);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ to: string; entries: number } | null>(null);

  const period = [...periods, ...monthPeriods].find((p) => p.id === periodId) ?? periods[0]!;
  const category = CATEGORIES.find((c) => c.id === categoryId)!;

  const rows = useMemo(
    () =>
      (all ?? []).filter((i) => {
        const at = Date.parse(i.at);
        return (period.from === undefined || at >= period.from) && (period.to === undefined || at <= period.to) && (!category.kinds || category.kinds.includes(i.kind));
      }),
    [all, period, category],
  );
  const totals = useMemo(() => flow(rows), [rows]);
  // Money in is drawn green inside the sentence, so split around it.
  const [flowBefore, flowAfter = ''] = t('activity.statement.flow', { out: localMoney(totals.out) }).split('{in}');

  const send = async () => {
    if (busy) return;
    setError(null);
    if (other && !/^\S+@\S+\.\S+$/.test(email.trim())) {
      setError(t('activity.statement.badEmail'));
      return;
    }
    setBusy(true);
    try {
      const res = await emailStatement(network, {
        ...(period.from !== undefined && { from: new Date(period.from).toISOString() }),
        ...(period.to !== undefined && { to: new Date(period.to).toISOString() }),
        ...(category.kinds && { kinds: [...category.kinds] }),
        ...(other && { email: email.trim() }),
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setSent({ to: res.to, entries: res.entries });
    } catch (err) {
      setError(err instanceof ApiError || err instanceof Error ? err.message : t('activity.statement.sendFail'));
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <View style={styles.root}>
        <ScreenHeader title={t('activity.statements')} />
        <View style={styles.done}>
          <View style={styles.doneIcon}>
            <Icon name="check" size={30} color={colors.ink} strokeWidth={2.6} />
          </View>
          <Text style={styles.doneTitle}>{t('activity.statement.sent')}</Text>
          <Text style={styles.doneBody}>
            {t(sent.entries === 1 ? 'activity.statement.sentBody.one' : 'activity.statement.sentBody.other', { count: sent.entries, period: period.label.toLowerCase(), to: sent.to })}
          </Text>
        </View>
        <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
          <PrimaryButton label={t('common.done')} layout="center" onPress={() => router.back()} />
        </View>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScreenHeader title={t('activity.statements')} />
      <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24 }}>
        <Text style={styles.intro}>{t('activity.statement.intro')}</Text>

        <Text style={styles.label}>{t('activity.statement.period')}</Text>
        <View style={styles.chips}>
          {periods.map((p) => (
            <Chip key={p.id} label={p.label} on={periodId === p.id} onPress={() => setPeriodId(p.id)} />
          ))}
        </View>

        {monthPeriods.length > 0 && (
          <>
            <Text style={styles.label}>{t('activity.statement.singleMonth')}</Text>
            <View style={styles.chips}>
              {monthPeriods.map((p) => (
                <Chip key={p.id} label={p.label} on={periodId === p.id} onPress={() => setPeriodId(p.id)} />
              ))}
            </View>
          </>
        )}

        <Text style={styles.label}>{t('activity.statement.include')}</Text>
        <View style={styles.chips}>
          {CATEGORIES.map((c) => (
            <Chip key={c.id} label={c.id === 'all' ? t('activity.statement.everything') : t(c.label)} on={categoryId === c.id} onPress={() => setCategoryId(c.id)} />
          ))}
        </View>

        <Text style={styles.label}>{t('activity.statement.sendTo')}</Text>
        <View style={styles.card}>
          <Pressable accessibilityRole="radio" accessibilityState={{ selected: !other }} onPress={() => setOther(false)} style={styles.radioRow}>
            <Radio on={!other} />
            <View style={{ flex: 1 }}>
              <Text style={styles.radioTitle}>{t('activity.statement.myEmail')}</Text>
              <Text style={styles.radioSub}>{t('activity.statement.myEmail.note')}</Text>
            </View>
          </Pressable>
          <View style={styles.rule} />
          <Pressable accessibilityRole="radio" accessibilityState={{ selected: other }} onPress={() => setOther(true)} style={styles.radioRow}>
            <Radio on={other} />
            <View style={{ flex: 1 }}>
              <Text style={styles.radioTitle}>{t('activity.statement.otherEmail')}</Text>
              <Text style={styles.radioSub}>{t('activity.statement.otherEmail.note')}</Text>
            </View>
          </Pressable>
          {other && (
            <TextInput
              value={email}
              onChangeText={setEmail}
              placeholder="name@example.com"
              placeholderTextColor={colors.dim}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              style={styles.input}
            />
          )}
        </View>

        <View style={styles.preview}>
          <View style={{ flex: 1 }}>
            <Text style={styles.previewKicker}>{t(rows.length === 1 ? 'activity.statement.entries.one' : 'activity.statement.entries.other', { count: rows.length })}</Text>
            <Text style={styles.previewText}>
              {flowBefore}
              <Text style={{ color: colors.up }}>{localMoney(totals.inn)}</Text>
              {flowAfter}
            </Text>
          </View>
        </View>

        {!!error && <Text style={styles.error}>{error}</Text>}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
        <PrimaryButton
          label={t('activity.statement.email')}
          layout="center"
          leading={<Icon name="receipt" size={20} color={colors.ink} strokeWidth={1.9} />}
          disabled={busy}
          loading={busy}
          onPress={send}
        />
      </View>
    </KeyboardAvoidingView>
  );
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      onPress={() => {
        Haptics.selectionAsync();
        onPress();
      }}
      style={[styles.chip, on && styles.chipOn]}
    >
      <Text style={[styles.chipText, on && { color: colors.ink }]}>{label}</Text>
    </Pressable>
  );
}

function Radio({ on }: { on: boolean }) {
  return (
    <View style={[styles.radio, on && { borderColor: colors.goldSoft }]}>{on && <View style={styles.radioDot} />}</View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  intro: { marginTop: 6, fontFamily: fonts.medium, fontSize: 14.5, lineHeight: 21, color: colors.mute },
  label: { marginTop: 26, marginBottom: 10, fontFamily: fonts.semibold, fontSize: 13, color: colors.mute },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { height: 40, paddingHorizontal: 16, borderRadius: 20, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.07)' },
  chipOn: { backgroundColor: colors.pill },
  chipText: { fontFamily: fonts.bold, fontSize: 14, color: colors.subtle },
  card: { borderRadius: 20, backgroundColor: colors.card, overflow: 'hidden' },
  radioRow: { paddingHorizontal: 16, paddingVertical: 15, flexDirection: 'row', alignItems: 'center', gap: 14 },
  rule: { height: StyleSheet.hairlineWidth, marginLeft: 16, backgroundColor: 'rgba(255,255,255,0.1)' },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: 'rgba(255,255,255,0.25)', alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.goldSoft },
  radioTitle: { fontFamily: fonts.semibold, fontSize: 15.5, color: colors.fg },
  radioSub: { marginTop: 1, fontFamily: fonts.medium, fontSize: 13, color: colors.mute },
  input: { marginHorizontal: 16, marginBottom: 16, height: 48, paddingHorizontal: 14, borderRadius: 14, fontFamily: fonts.medium, fontSize: 16, color: colors.fg, backgroundColor: 'rgba(255,255,255,0.07)' },
  preview: { marginTop: 22, padding: 16, flexDirection: 'row', alignItems: 'center', borderRadius: 20, backgroundColor: colors.card },
  previewKicker: { fontFamily: fonts.bold, fontSize: 11, letterSpacing: 1, color: colors.mute },
  previewText: { marginTop: 4, fontFamily: fonts.bold, fontSize: 17, letterSpacing: tracking(-1, 17), color: colors.fg },
  error: { marginTop: 14, fontFamily: fonts.semibold, fontSize: 14, color: colors.down },
  footer: { paddingHorizontal: 20, paddingTop: 10 },
  done: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, gap: 12 },
  doneIcon: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.up },
  doneTitle: { marginTop: 6, fontFamily: fonts.extrabold, fontSize: 26, letterSpacing: tracking(-3, 26), color: colors.fg },
  doneBody: { textAlign: 'center', fontFamily: fonts.medium, fontSize: 15, lineHeight: 22, color: colors.mute },
});
