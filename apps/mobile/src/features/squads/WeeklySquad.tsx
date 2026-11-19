import { StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Person } from '@/features/avatars/Person';
import { useT } from '@/lib/i18n';
import { colors, fonts, tracking } from '@/theme';

/** What the Weekly squad screen renders. The API should return this for a squad that repeats. */
export type WeeklySquadData = {
  name: string;
  streakWeeks: number;
  stock: string;
  seatPrice: string;
  schedule: string;
  /** One entry per week of the streak window; true when the squad bought that week. */
  weeks: boolean[];
  members: { handle: string; avatar: string | null; streak: number; paid: boolean }[];
  stackedTotal: string;
  boostPct: number;
};

/**
 * TODO(api): GET /v1/squads/:id/weekly. Weekly squads (a repeating buy with a streak and a boost that
 * grows with it) have no backend yet, so this reads null and the screen says so.
 */
function useWeekly(): WeeklySquadData | null {
  return null;
}

export function WeeklySquad() {
  const t = useT();
  const data = useWeekly();
  return (
    <View style={styles.root}>
      <View pointerEvents="none" style={styles.tint} />
      <ScreenHeader title={t('squads.weekly.title')} />
      {!data ? (
        <View style={styles.empty}>
          <Icon name="clock" size={30} color={colors.goldSoft} strokeWidth={1.8} />
          <Text style={styles.emptyTitle}>{t('squads.weekly.emptyTitle')}</Text>
          <Text style={styles.emptySub}>{t('squads.weekly.emptySub')}</Text>
        </View>
      ) : (
        <View style={styles.body}>
          <Text style={styles.streak}>{t('squads.weekly.streak', { n: data.streakWeeks })}</Text>
          <Text style={styles.name}>{data.name}</Text>
          <Text style={styles.meta}>{t('squads.weekly.meta', { stock: data.stock, price: data.seatPrice, schedule: data.schedule })}</Text>
          <View style={styles.dots}>
            {data.weeks.map((on, i) => (
              <View key={i} style={[styles.dot, on && styles.dotOn]}>
                {on && <Icon name="check" size={14} color={colors.ink} strokeWidth={2.6} />}
              </View>
            ))}
          </View>
          <View style={styles.card}>
            {data.members.map((m) => (
              <View key={m.handle} style={styles.member}>
                <Person avatar={m.avatar} size={36} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.memberName}>{m.handle}</Text>
                  <Text style={styles.meta}>{t('squads.weekly.streak', { n: m.streak })}</Text>
                </View>
                <Text style={[styles.paid, !m.paid && { color: colors.mute }]}>{m.paid ? t('squads.weekly.paid') : t('squads.weekly.nudge')}</Text>
              </View>
            ))}
          </View>
          <View style={styles.stats}>
            <View style={styles.stat}><Text style={styles.meta}>{t('squads.weekly.stacked')}</Text><Text style={styles.statValue}>{data.stackedTotal}</Text></View>
            <View style={styles.stat}><Text style={styles.meta}>{t('squads.weekly.boostNow')}</Text><Text style={[styles.statValue, { color: colors.goldSoft }]}>+{data.boostPct}%</Text></View>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  tint: { display: 'none' },
  empty: { flex: 1, paddingHorizontal: 40, alignItems: 'center', justifyContent: 'center', gap: 12 },
  emptyTitle: { fontFamily: fonts.extrabold, fontSize: 24, letterSpacing: tracking(-3, 24), color: colors.fg, textAlign: 'center' },
  emptySub: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 21, color: colors.mute, textAlign: 'center' },
  body: { padding: 20 },
  streak: { fontFamily: fonts.bold, fontSize: 14, color: colors.goldSoft },
  name: { marginTop: 6, fontFamily: fonts.extrabold, fontSize: 40, letterSpacing: tracking(-5, 40), color: colors.fg },
  meta: { marginTop: 2, fontFamily: fonts.medium, fontSize: 13, color: colors.mute },
  dots: { marginVertical: 18, flexDirection: 'row', gap: 8 },
  dot: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  dotOn: { backgroundColor: colors.goldSoft },
  card: { paddingHorizontal: 16, borderRadius: 24, backgroundColor: colors.card },
  member: { height: 64, flexDirection: 'row', alignItems: 'center', gap: 12 },
  memberName: { fontFamily: fonts.bold, fontSize: 16, color: colors.fg },
  paid: { fontFamily: fonts.bold, fontSize: 14, color: colors.up },
  stats: { marginTop: 14, flexDirection: 'row', gap: 12 },
  stat: { flex: 1, padding: 16, borderRadius: 20, backgroundColor: colors.card },
  statValue: { marginTop: 4, fontFamily: fonts.extrabold, fontSize: 24, color: colors.fg },
});
