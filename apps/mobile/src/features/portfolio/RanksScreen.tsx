import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassIconButton } from '@/components/GlassIconButton';
import { Person } from '@/features/avatars/Person';
import { useQuery } from '@/lib/cache';
import { useT } from '@/lib/i18n';
import { queries } from '@/lib/queries';
import { colors, fonts, tracking, vivid } from '@/theme';

const medals = [vivid.amber, '#C9CED6', '#E0905A'];

/** The Ranks tab: the most active members, by squads joined. */
export function RanksScreen() {
  const t = useT();
  const insets = useSafeAreaInsets();
  const ranks = useQuery(queries.recommended());
  const users = ranks.data ?? (ranks.error ? [] : null);

  return (
    <View style={styles.root}>
      <View pointerEvents="none" style={styles.tint} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingTop: insets.top + 12, paddingBottom: 32 }}
      >
        <View style={styles.back}>
          <GlassIconButton icon="chevronLeft" size={40} accessibilityLabel={t('common.back')} onPress={() => router.back()} />
        </View>
        <Text style={styles.title}>{t('portfolio.ranks.title')}</Text>
        <Text style={styles.sub}>{t('portfolio.ranks.sub')}</Text>
        <View style={styles.list}>
          {users?.map((u, i) => (
            <Pressable
              key={u.address}
              accessibilityRole="button"
              disabled={!u.handle}
              onPress={() => router.push({ pathname: '/u/[handle]', params: { handle: u.handle! } })}
              style={({ pressed }) => [styles.row, i < 3 && { borderColor: `${medals[i]}66` }, pressed && { opacity: 0.8 }]}
            >
              <Text style={[styles.rank, i < 3 && { color: medals[i] }]}>{i + 1}</Text>
              <Person avatar={u.avatar} size={44} />
              <Text style={styles.handle}>@{u.handle}</Text>
              <Text style={styles.count}>
                {t(u.squads === 1 ? 'portfolio.squads.one' : 'portfolio.squads.other', { count: u.squads })}
              </Text>
            </Pressable>
          ))}
          {users === null && <Text style={styles.note}>{t('common.loading')}</Text>}
          {users?.length === 0 && <Text style={styles.note}>{t('portfolio.ranks.empty')}</Text>}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0B0A12' },
  back: { paddingHorizontal: 20, marginBottom: 6, alignItems: 'flex-start' },
  tint: { display: 'none' },
  title: { marginHorizontal: 20, fontFamily: fonts.extrabold, fontSize: 32, letterSpacing: tracking(-4, 32), color: colors.fg },
  sub: { marginHorizontal: 20, marginTop: 2, fontFamily: fonts.medium, fontSize: 14, color: 'rgba(237,235,230,0.65)' },
  list: { marginHorizontal: 20, marginTop: 16, gap: 8 },
  row: {
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 22,
    backgroundColor: '#161422',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  rank: { width: 24, textAlign: 'center', fontFamily: fonts.extrabold, fontSize: 18, color: colors.mute },
  handle: { flex: 1, fontFamily: fonts.bold, fontSize: 16, color: colors.fg },
  count: { fontFamily: fonts.bold, fontSize: 14, color: vivid.violet },
  note: { paddingVertical: 20, textAlign: 'center', fontFamily: fonts.medium, fontSize: 14, color: 'rgba(237,235,230,0.6)' },
});
