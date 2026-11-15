import { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/Icon';
import { ScreenHeader } from '@/components/ScreenHeader';
import { colors, fonts, tracking, vivid } from '@/theme';

import type { ActivityItem } from './types';
import { useActivity } from './useActivity';

const KIND: Record<ActivityItem['kind'], { icon: IconName; tone: string; bg: string }> = {
  filled: { icon: 'check', tone: colors.up, bg: 'rgba(47,213,116,0.14)' },
  boost: { icon: 'bolt', tone: colors.goldSoft, bg: 'rgba(217,208,174,0.14)' },
  deposit: { icon: 'bank', tone: colors.goldSoft, bg: 'rgba(217,208,174,0.14)' },
  refund: { icon: 'undo', tone: colors.body, bg: 'rgba(255,255,255,0.08)' },
};

const dayLabel = (iso: string) => {
  const days = Math.floor((startOfDay(Date.now()) - startOfDay(new Date(iso).getTime())) / 86_400_000);
  return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : 'Earlier';
};
const startOfDay = (t: number) => new Date(new Date(t).setHours(0, 0, 0, 0)).getTime();

/** Everything that happened to the person's money and squads, newest first. */
export function ActivityScreen() {
  const insets = useSafeAreaInsets();
  const { items } = useActivity();

  const groups = useMemo(() => {
    const map = new Map<string, ActivityItem[]>();
    for (const it of items ?? []) map.set(dayLabel(it.at), [...(map.get(dayLabel(it.at)) ?? []), it]);
    return [...map.entries()];
  }, [items]);
  const pending = (items ?? []).filter((i) => i.pending).length;
  const done = (items?.length ?? 0) - pending;

  return (
    <View style={styles.root}>
      <View pointerEvents="none" style={styles.tint} />
      <ScreenHeader title="Activity" />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + 32 }}>
        <View style={styles.summary}>
          <Text style={styles.kicker}>THIS WEEK</Text>
          <Text style={styles.big}>
            {items?.length ?? 0} {items?.length === 1 ? 'move' : 'moves'}
          </Text>
          <Text style={styles.sub}>Squads, boosts and money in, all in one place.</Text>
          <View style={styles.pills}>
            <View style={styles.pill}>
              <View style={[styles.dot, { backgroundColor: colors.up }]} />
              <Text style={styles.pillLabel}>Done</Text>
              <Text style={styles.pillValue}>{done}</Text>
            </View>
            <View style={styles.pill}>
              <View style={[styles.dot, { backgroundColor: vivid.amber }]} />
              <Text style={styles.pillLabel}>Pending</Text>
              <Text style={styles.pillValue}>{pending}</Text>
            </View>
          </View>
        </View>

        {groups.map(([label, rows]) => (
          <View key={label}>
            <Text style={styles.group}>{label.toUpperCase()}</Text>
            {rows.map((it) => {
              const k = KIND[it.kind];
              return (
                <View key={it.id} style={styles.row}>
                  <View style={[styles.icon, { backgroundColor: k.bg }]}>
                    <Icon name={k.icon} size={20} color={k.tone} strokeWidth={2} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowTitle}>{it.title}</Text>
                    <Text style={styles.rowSub}>{it.subtitle}</Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={[styles.amount, it.kind === 'filled' && { color: colors.up }, it.kind === 'boost' && { color: colors.goldSoft }]}>{it.amount}</Text>
                    {!!it.amountNote && <Text style={styles.rowSub}>{it.amountNote}</Text>}
                  </View>
                </View>
              );
            })}
          </View>
        ))}
        {items?.length === 0 && <Text style={styles.empty}>Nothing yet. Join a squad and it shows up here.</Text>}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  tint: { display: 'none' },
  summary: { padding: 20, borderRadius: 28, backgroundColor: colors.card },
  kicker: { fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: colors.mute },
  big: { marginTop: 8, fontFamily: fonts.extrabold, fontSize: 40, letterSpacing: tracking(-4, 40), color: colors.fg },
  sub: { marginTop: 6, fontFamily: fonts.medium, fontSize: 15, color: colors.mute },
  pills: { marginTop: 18, flexDirection: 'row', gap: 10 },
  pill: { flex: 1, height: 48, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.06)' },
  dot: { width: 7, height: 7, borderRadius: 4 },
  pillLabel: { flex: 1, fontFamily: fonts.semibold, fontSize: 15, color: colors.body },
  pillValue: { fontFamily: fonts.bold, fontSize: 16, color: colors.fg },
  group: { marginTop: 24, marginBottom: 6, fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: colors.mute },
  row: { paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 14 },
  icon: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontFamily: fonts.bold, fontSize: 17, color: colors.fg },
  rowSub: { marginTop: 2, fontFamily: fonts.medium, fontSize: 13, color: colors.mute },
  amount: { fontFamily: fonts.bold, fontSize: 17, color: colors.fg },
  empty: { paddingVertical: 36, textAlign: 'center', fontFamily: fonts.medium, fontSize: 14, color: colors.mute },
});
