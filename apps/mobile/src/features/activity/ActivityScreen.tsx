import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/Icon';
import { ScreenHeader } from '@/components/ScreenHeader';
import { OptionSheet } from '@/components/OptionSheet';
import { TickerBadge } from '@/features/home/TickerBadge';
import { BaseLogo } from './BaseLogo';
import { EquivalentOrders } from './EquivalentOrders';
import { localMoney } from '@/lib/currency';
import { intlTag, useT, type Key } from '@/lib/i18n';
import { colors, fonts, tracking } from '@/theme';

import { CATEGORIES, flow, monthKey, monthName, STATUSES } from './shared';
import type { ActivityItem } from './types';
import { useActivity } from './useActivity';

const KIND: Record<ActivityItem['kind'], { icon: IconName; tone: string }> = {
  filled: { icon: 'check', tone: colors.up },
  boost: { icon: 'bolt', tone: colors.goldSoft },
  deposit: { icon: 'download', tone: colors.up },
  seat: { icon: 'users', tone: colors.body },
  withdrawal: { icon: 'arrowUp', tone: colors.body },
  sale: { icon: 'chart', tone: colors.body },
  refund: { icon: 'undo', tone: colors.body },
};

const STATUS_LABEL: Record<ActivityItem['status'], Key> = { completed: 'activity.status.completed', pending: 'activity.status.pending', reversed: 'activity.status.reversed' };

/** Every move of the person's money and stock: filter by category, status and month, and email a statement. */
export function ActivityScreen() {
  const t = useT();
  const insets = useSafeAreaInsets();
  const { items: all } = useActivity();
  const [category, setCategory] = useState('all');
  const [status, setStatus] = useState('all');
  const [month, setMonth] = useState('all');
  const [open, setOpen] = useState<null | 'category' | 'status' | 'month'>(null);

  const months = useMemo(() => [...new Set((all ?? []).map((i) => monthKey(i.at)))].sort().reverse(), [all]);

  const items = useMemo(() => {
    const kinds = CATEGORIES.find((c) => c.id === category)!.kinds;
    const want = STATUSES.find((x) => x.id === status)!.value;
    return (all ?? []).filter((i) => (!kinds || kinds.includes(i.kind)) && (!want || i.status === want) && (month === 'all' || monthKey(i.at) === month));
  }, [all, category, status, month]);

  const totals = useMemo(() => flow(items), [items]);

  const groups = useMemo(() => {
    const map = new Map<string, ActivityItem[]>();
    for (const it of items) {
      const k = monthKey(it.at);
      map.set(k, [...(map.get(k) ?? []), it]);
    }
    return [...map.entries()];
  }, [items]);

  return (
    <View style={styles.root}>
      <ScreenHeader
        title={t('activity.title')}
        right={
          <Pressable accessibilityRole="button" accessibilityLabel={t('activity.statements')} hitSlop={8} onPress={() => router.push('/statement')} style={styles.statementBtn}>
            <Icon name="receipt" size={16} color={colors.fg} strokeWidth={2} />
            <Text style={styles.statementText}>{t('activity.statements')}</Text>
          </Pressable>
        }
      />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: insets.bottom + 32 }}>
        <View style={styles.summary}>
          <View style={{ flex: 1 }}>
            <Text style={styles.kicker}>{t('activity.moneyIn')}</Text>
            <Text style={[styles.big, { color: colors.up }]}>{localMoney(totals.inn)}</Text>
          </View>
          <View style={styles.rule} />
          <View style={{ flex: 1, paddingLeft: 18 }}>
            <Text style={styles.kicker}>{t('activity.moneyOut')}</Text>
            <Text style={styles.big}>{localMoney(totals.out)}</Text>
          </View>
        </View>

        <View style={styles.selects}>
          <Select label={t(CATEGORIES.find((c) => c.id === category)!.label)} on={category !== 'all'} onPress={() => setOpen('category')} />
          <Select label={t(STATUSES.find((x) => x.id === status)!.label)} on={status !== 'all'} onPress={() => setOpen('status')} />
          <Select label={month === 'all' ? t('activity.allTime') : monthName(month)} on={month !== 'all'} onPress={() => setOpen('month')} />
        </View>

        {groups.map(([key, rows]) => (
          <View key={key}>
            <Text style={styles.group}>{monthName(key)}</Text>
            {rows.map((it) => {
              const k = KIND[it.kind];
              return (
                <View key={it.id} style={styles.row}>
                  {it.network ? (
                    <BaseLogo size={44} />
                  ) : it.ticker ? (
                    <View style={{ width: 44, height: 44 }}>
                      <TickerBadge ticker={it.ticker} size={44} icon={it.icon} />
                      {(it.kind === 'seat' || it.kind === 'refund' || it.kind === 'filled') && (
                        <View style={styles.squadDot}>
                          <Icon name="users" size={10} color={colors.ink} strokeWidth={2.4} />
                        </View>
                      )}
                    </View>
                  ) : (
                    <View style={styles.icon}>
                      <Icon name={k.icon} size={19} color={k.tone} strokeWidth={2} />
                    </View>
                  )}
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowTitle}>{it.title}</Text>
                    <Text style={styles.rowSub}>
                      {new Date(it.at).toLocaleDateString(intlTag(), { month: 'short', day: 'numeric' })} · {it.subtitle}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 2 }}>
                    <Text style={[styles.amount, (it.kind === 'filled' || it.kind === 'deposit' || it.kind === 'refund') && { color: colors.up }, it.status === 'reversed' && { color: colors.mute, textDecorationLine: 'line-through' }]}>
                      {it.amount}
                    </Text>
                    <Text style={[styles.status, it.status === 'pending' && { color: colors.goldSoft }]}>{t(STATUS_LABEL[it.status])}</Text>
                  </View>
                </View>
              );
            })}
          </View>
        ))}
        {items.length === 0 && (
          <Text style={styles.empty}>
            {all === null ? t('common.loading') : all.length === 0 ? t('activity.empty') : t('activity.noMatch')}
          </Text>
        )}
        <EquivalentOrders />
      </ScrollView>

      <OptionSheet
        visible={open === 'category'}
        title={t('activity.category')}
        options={CATEGORIES.map((c) => ({ id: c.id, label: t(c.label) }))}
        selected={category}
        onSelect={setCategory}
        onClose={() => setOpen(null)}
      />
      <OptionSheet
        visible={open === 'status'}
        title={t('activity.status')}
        options={STATUSES.map((x) => ({ id: x.id, label: t(x.label) }))}
        selected={status}
        onSelect={setStatus}
        onClose={() => setOpen(null)}
      />
      <OptionSheet
        visible={open === 'month'}
        title={t('activity.month')}
        options={[{ id: 'all', label: t('activity.allTime') }, ...months.map((m) => ({ id: m, label: monthName(m) }))]}
        selected={month}
        onSelect={setMonth}
        onClose={() => setOpen(null)}
      />
    </View>
  );
}

function Select({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={[styles.select, on && styles.selectOn]}>
      <Text style={[styles.selectText, on && { color: colors.fg }]} numberOfLines={1}>
        {label}
      </Text>
      <Icon name="chevronDown" size={14} color={on ? colors.fg : colors.mute} strokeWidth={2} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  statementBtn: { height: 36, paddingHorizontal: 13, borderRadius: 18, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.08)' },
  statementText: { fontFamily: fonts.semibold, fontSize: 13.5, color: colors.fg },
  summary: { marginTop: 8, padding: 20, flexDirection: 'row', alignItems: 'center', borderRadius: 24, backgroundColor: colors.card },
  rule: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch', backgroundColor: 'rgba(255,255,255,0.14)' },
  kicker: { fontFamily: fonts.bold, fontSize: 11, letterSpacing: 1, color: colors.mute },
  big: { marginTop: 6, fontFamily: fonts.extrabold, fontSize: 24, letterSpacing: tracking(-2.5, 24), color: colors.fg },
  selects: { marginTop: 14, flexDirection: 'row', gap: 8 },
  select: { flex: 1, height: 40, paddingHorizontal: 12, borderRadius: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4, backgroundColor: 'rgba(255,255,255,0.06)' },
  selectOn: { backgroundColor: 'rgba(255,255,255,0.14)' },
  selectText: { flex: 1, fontFamily: fonts.semibold, fontSize: 13, color: colors.subtle },
  group: { marginTop: 26, marginBottom: 4, fontFamily: fonts.bold, fontSize: 13, color: colors.mute },
  row: { paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 14 },
  squadDot: { position: 'absolute', right: -3, bottom: -3, width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.goldSoft, borderWidth: 2, borderColor: colors.bg },
  icon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.07)' },
  rowTitle: { fontFamily: fonts.bold, fontSize: 16, color: colors.fg },
  rowSub: { marginTop: 2, fontFamily: fonts.medium, fontSize: 13, color: colors.mute },
  amount: { fontFamily: fonts.bold, fontSize: 16, color: colors.fg },
  status: { fontFamily: fonts.medium, fontSize: 12, color: colors.mute },
  empty: { paddingVertical: 40, textAlign: 'center', fontFamily: fonts.medium, fontSize: 14, color: colors.mute },
});
