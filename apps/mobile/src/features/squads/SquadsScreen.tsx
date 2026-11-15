import { useStockIcons } from '@/features/stocks/useStockIcons';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassIconButton } from '@/components/GlassIconButton';
import { Icon } from '@/components/Icon';
import { timeLeft, tickerOf } from '@/features/home/format';
import { paletteFor, TickerBadge } from '@/features/home/TickerBadge';
import { dollars } from '@/features/home/numbers';
import { useQuery } from '@/lib/cache';
import type { OpenSquad } from '@/lib/api';
import { queries } from '@/lib/queries';
import { colors, fonts, tracking } from '@/theme';

/** Filters from the design. Only "All" has data behind it today; the rest are ready for the API. */
const FILTERS = ['All', 'Weekly', 'Baskets', 'Earnings'] as const;
type Filter = (typeof FILTERS)[number];

/** The Squads tab: every squad still filling, with a quick way into the fullest one. */
export function SquadsScreen() {
  const insets = useSafeAreaInsets();
  const query = useQuery(queries.openSquads());
  const [filter, setFilter] = useState<Filter>('All');
  const [refreshing, setRefreshing] = useState(false);
  const squads = query.data ?? (query.error ? [] : null);
  const fullest = useMemo(() => (squads && squads.length ? squads[0]! : null), [squads]);
  const shown = filter === 'All' ? squads : [];

  return (
    <View style={styles.root}>
      <View pointerEvents="none" style={styles.tint} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingTop: insets.top + 12, paddingBottom: 130 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={colors.mute}
            onRefresh={async () => {
              setRefreshing(true);
              await query.refresh();
              setRefreshing(false);
            }}
          />
        }
      >
        <View style={styles.head}>
          <View style={styles.titleRow}>
            <GlassIconButton icon="chevronLeft" size={40} accessibilityLabel="Back" onPress={() => router.back()} />
            <Text style={styles.title}>Squads</Text>
          </View>
          <View style={styles.headRight}>
            <GlassIconButton icon="pin" accessibilityLabel="Squads near you" onPress={() => router.push('/nearby')} />
            <GlassIconButton icon="trophy" accessibilityLabel="Leaderboard" onPress={() => router.push('/ranks')} />
            <GlassIconButton icon="search" accessibilityLabel="Search" onPress={() => router.push('/search')} />
          </View>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
          {FILTERS.map((f) => (
            <Pressable
              key={f}
              accessibilityRole="button"
              accessibilityState={{ selected: f === filter }}
              onPress={() => {
                Haptics.selectionAsync();
                setFilter(f);
              }}
              style={[styles.filter, f === filter && styles.filterOn]}
            >
              <Text style={[styles.filterText, f === filter && { color: colors.ink }]}>{f}</Text>
            </Pressable>
          ))}
        </ScrollView>

        {fullest && filter === 'All' && (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push({ pathname: '/squad/join/[id]', params: { id: fullest.id } })}
            style={({ pressed }) => [styles.quick, pressed && { opacity: 0.8 }]}
          >
            <View style={styles.quickIcon}>
              <Icon name="bolt" size={22} color={colors.ink} strokeWidth={2} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.quickTitle}>Quick join</Text>
              <Text style={styles.quickSub}>Drop into the fullest {tickerOf(fullest)}c squad</Text>
            </View>
            <Icon name="chevronRight" size={18} color={colors.mute} />
          </Pressable>
        )}

        <View style={styles.list}>
          {shown?.map((s) => <SquadCard key={s.id} squad={s} />)}
          {shown === null && <Text style={styles.note}>Loading…</Text>}
          {shown?.length === 0 && (
            <Text style={styles.note}>
              {filter === 'All' ? 'No squads are filling right now. Start one from a stock page.' : `${filter} squads are on the way.`}
            </Text>
          )}
        </View>
      </ScrollView>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Start a squad"
        onPress={() => router.push('/squad/new')}
        style={[styles.fab, { bottom: insets.bottom + 18 }]}
      >
        <Icon name="plus" size={24} color={colors.ink} strokeWidth={2.4} />
      </Pressable>
    </View>
  );
}

function SquadCard({ squad }: { squad: OpenSquad }) {
  const ticker = tickerOf(squad);
  const iconOf = useStockIcons();
  const p = paletteFor(ticker);
  const pct = squad.seats ? squad.seatsTaken / squad.seats : 0;
  const slots = Array.from({ length: Math.min(squad.seats, 5) }, (_, i) => i < squad.seatsTaken);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: '/squad/[id]', params: { id: squad.id } })}
      style={({ pressed }) => [styles.card, { backgroundImage: `linear-gradient(160deg, ${p.tint}, rgba(26,25,23,0.9) 60%)` }, pressed && { opacity: 0.85 }]}
    >
      <View style={styles.cardTop}>
        <TickerBadge ticker={ticker} size={44} icon={iconOf(squad.stock.address)} />
        <View style={{ flex: 1 }}>
          <Text style={styles.cardTitle}>{ticker}c squad</Text>
          <Text style={styles.cardSub}>
            {dollars(squad.seatPrice)} a seat · {squad.seats} seats
          </Text>
        </View>
        <View style={styles.time}>
          <Icon name="clock" size={13} color={colors.mute} strokeWidth={2} />
          <Text style={styles.timeText}>{timeLeft(squad.deadline).replace(' left', '')}</Text>
        </View>
      </View>
      <View style={styles.cardBottom}>
        <View style={styles.seats}>
          {slots.map((taken, i) => (
            <View key={i} style={[styles.seat, taken ? { backgroundColor: p.from } : styles.seatOpen, i > 0 && { marginLeft: -8 }]}>
              {!taken && <Icon name="plus" size={12} color={colors.mute} strokeWidth={2.4} />}
            </View>
          ))}
        </View>
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${Math.max(4, pct * 100)}%` }]} />
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  tint: { display: 'none' },
  head: { marginHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headRight: { flexDirection: 'row', gap: 10 },
  title: { fontFamily: fonts.extrabold, fontSize: 36, letterSpacing: tracking(-4, 36), color: colors.fg },
  filters: { paddingHorizontal: 20, paddingVertical: 16, gap: 10 },
  filter: { height: 44, paddingHorizontal: 20, borderRadius: 22, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  filterOn: { backgroundColor: colors.pill },
  filterText: { fontFamily: fonts.bold, fontSize: 15, color: colors.fg },
  quick: { marginHorizontal: 20, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: 24, backgroundColor: colors.card },
  quickIcon: { width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.goldSoft },
  quickTitle: { fontFamily: fonts.bold, fontSize: 17, color: colors.fg },
  quickSub: { marginTop: 2, fontFamily: fonts.medium, fontSize: 13, color: colors.mute },
  list: { marginHorizontal: 20, marginTop: 14, gap: 12 },
  card: { padding: 16, borderRadius: 28, backgroundColor: colors.card, gap: 14 },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  badge: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontFamily: fonts.extrabold, fontSize: 20, color: '#fff' },
  cardTitle: { fontFamily: fonts.bold, fontSize: 18, letterSpacing: tracking(-2, 18), color: colors.fg },
  cardSub: { marginTop: 2, fontFamily: fonts.medium, fontSize: 13, color: colors.mute },
  time: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  timeText: { fontFamily: fonts.semibold, fontSize: 14, color: colors.mute },
  cardBottom: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  seats: { flexDirection: 'row' },
  seat: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.card },
  seatOpen: { backgroundColor: 'rgba(255,255,255,0.1)' },
  track: { flex: 1, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.12)' },
  fill: { height: 5, borderRadius: 3, backgroundColor: colors.goldSoft },
  note: { paddingVertical: 28, textAlign: 'center', fontFamily: fonts.medium, fontSize: 14, color: colors.mute },
  fab: { position: 'absolute', right: 20, width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.goldSoft },
});
