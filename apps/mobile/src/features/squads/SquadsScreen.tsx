import { useStockIcons } from '@/features/stocks/useStockIcons';
import { useStockNames } from '@/lib/stockNames';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassIconButton } from '@/components/GlassIconButton';
import { Icon } from '@/components/Icon';
import { OptionSheet } from '@/components/OptionSheet';
import { tickerOf } from '@/features/home/format';
import { TickerBadge } from '@/features/home/TickerBadge';
import { dollars } from '@/features/home/numbers';
import { useQuery } from '@/lib/cache';
import type { OpenSquad } from '@/lib/api';
import { queries } from '@/lib/queries';
import { colors, fonts, tracking } from '@/theme';

import { SeatBar } from './SeatBar';
import { useCountdown } from './useCountdown';

const DAY = 24 * 3600 * 1000;

/** The first three filter the live list; the last three are squad types still on the way. */
const FILTERS = ['All', 'Almost full', 'Ending soon', 'Weekly', 'Baskets', 'Earnings'] as const;
type Filter = (typeof FILTERS)[number];
const COMING: Filter[] = ['Weekly', 'Baskets', 'Earnings'];

const SORTS = [
  { id: 'full', label: 'Closest to full' },
  { id: 'ending', label: 'Ending soonest' },
  { id: 'cheap', label: 'Cheapest seat' },
] as const;
type Sort = (typeof SORTS)[number]['id'];

const fill = (s: OpenSquad) => s.seatsTaken / Math.max(1, s.seats);
const almostFull = (s: OpenSquad) => s.seatsLeft === 1 || fill(s) >= 0.6;
const endingSoon = (s: OpenSquad, now: number) => new Date(s.deadline).getTime() - now < DAY;

/** The Squads tab: every squad still filling, searchable and sortable, each card showing seat, seats and time. */
export function SquadsScreen() {
  useStockNames();
  const insets = useSafeAreaInsets();
  const query = useQuery(queries.openSquads());
  const [filter, setFilter] = useState<Filter>('All');
  const [sort, setSort] = useState<Sort>('full');
  const [sortOpen, setSortOpen] = useState(false);
  const [q, setQ] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const squads = query.data ?? (query.error ? [] : null);

  const shown = useMemo(() => {
    if (!squads) return null;
    if (COMING.includes(filter)) return [];
    const now = Date.now();
    const needle = q.trim().toLowerCase();
    const list = squads.filter((s) => {
      if (filter === 'Almost full' && !almostFull(s)) return false;
      if (filter === 'Ending soon' && !endingSoon(s, now)) return false;
      if (!needle) return true;
      return tickerOf(s).toLowerCase().includes(needle) || (s.stock.name ?? '').toLowerCase().includes(needle);
    });
    if (sort === 'ending') return [...list].sort((a, b) => new Date(a.deadline).getTime() - new Date(b.deadline).getTime());
    if (sort === 'cheap') return [...list].sort((a, b) => Number(BigInt(a.seatPrice) - BigInt(b.seatPrice)));
    return [...list].sort((a, b) => fill(b) - fill(a));
  }, [squads, filter, sort, q]);

  return (
    <View style={styles.root}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingTop: insets.top + 24, paddingBottom: 140 }}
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
          <Text style={styles.title}>Squads</Text>
          <View style={styles.headRight}>
            <GlassIconButton icon="trophy" size={48} accessibilityLabel="Leaderboard" onPress={() => router.push('/ranks')} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Start a squad"
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                router.push('/squad/new');
              }}
              style={({ pressed }) => [styles.add, pressed && { transform: [{ scale: 0.94 }] }]}
            >
              <Icon name="plus" size={22} color={colors.ink} strokeWidth={2.4} />
            </Pressable>
          </View>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
          {FILTERS.map((f) => {
            const on = f === filter;
            return (
              <Pressable
                key={f}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                onPress={() => {
                  Haptics.selectionAsync();
                  setFilter(f);
                }}
                style={[styles.filter, on && styles.filterOn]}
              >
                <Text style={[styles.filterText, on && { color: colors.ink }]}>{f}</Text>
              </Pressable>
            );
          })}
          <Pressable accessibilityRole="button" onPress={() => router.push('/nearby')} style={[styles.filter, styles.filterNear]}>
            <Icon name="pin" size={14} color={colors.subtle} strokeWidth={2} />
            <Text style={styles.filterText}>Near me</Text>
          </Pressable>
        </ScrollView>

        <View style={styles.search}>
          <Icon name="search" size={18} color={colors.mute} strokeWidth={2} />
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder="Search squads or stocks"
            placeholderTextColor={colors.dim}
            style={styles.searchInput}
            returnKeyType="search"
            autoCorrect={false}
            autoCapitalize="none"
          />
          {q ? (
            <Pressable accessibilityLabel="Clear" hitSlop={10} onPress={() => setQ('')}>
              <Icon name="close" size={16} color={colors.mute} strokeWidth={2.2} />
            </Pressable>
          ) : (
            <Pressable accessibilityRole="button" accessibilityLabel="Sort" hitSlop={10} onPress={() => setSortOpen(true)}>
              <Icon name="sliders" size={18} color={colors.subtle} strokeWidth={1.9} />
            </Pressable>
          )}
        </View>

        <View style={styles.list}>
          {shown && shown.length > 0 && (
            <Text style={styles.count}>
              {shown.length} {shown.length === 1 ? 'squad' : 'squads'} filling · {SORTS.find((s) => s.id === sort)!.label.toLowerCase()}
            </Text>
          )}
          {shown?.map((s) => <SquadCard key={s.id} squad={s} />)}
          {shown === null && <Text style={styles.note}>Loading…</Text>}
          {shown?.length === 0 && (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>
                {COMING.includes(filter) ? `${filter} squads` : q ? 'No match' : filter === 'All' ? 'No squads filling' : 'Nothing here right now'}
              </Text>
              <Text style={styles.note}>
                {COMING.includes(filter)
                  ? 'These are on the way.'
                  : q
                    ? `No open squad for “${q.trim()}”. Start one from its stock page.`
                    : 'Start one from a stock page and invite your friends.'}
              </Text>
              {!COMING.includes(filter) && (
                <Pressable accessibilityRole="button" onPress={() => router.push('/squad/new')} style={({ pressed }) => [styles.emptyBtn, pressed && { opacity: 0.85 }]}>
                  <Text style={styles.emptyBtnText}>Start a squad</Text>
                </Pressable>
              )}
            </View>
          )}
        </View>
      </ScrollView>

      <OptionSheet
        visible={sortOpen}
        title="Sort squads"
        options={SORTS.map((s) => ({ id: s.id, label: s.label }))}
        selected={sort}
        onSelect={(id) => setSort(id as Sort)}
        onClose={() => setSortOpen(false)}
      />
    </View>
  );
}

/** Pastel status chip: the one splash of colour on a card. */
function statusOf(s: OpenSquad, urgent: boolean): { label: string; bg: string } {
  if (urgent || endingSoon(s, Date.now())) return { label: 'Ending soon', bg: '#FFB8A6' };
  if (s.seatsLeft === 1) return { label: 'Last seat', bg: '#E6F49B' };
  if (almostFull(s)) return { label: 'Almost full', bg: '#E6F49B' };
  if (s.seatsTaken === 0) return { label: 'Be first', bg: '#A6E8F5' };
  return { label: 'Filling', bg: '#C9BCFF' };
}

function SquadCard({ squad }: { squad: OpenSquad }) {
  const ticker = tickerOf(squad);
  const iconOf = useStockIcons();
  const cd = useCountdown(squad.deadline);
  const status = statusOf(squad, cd.urgent);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${ticker} squad, ${dollars(squad.seatPrice)} a seat, ${squad.seatsTaken} of ${squad.seats} seats taken, ${cd.text} left`}
      onPress={() => {
        Haptics.selectionAsync();
        router.push({ pathname: '/squad/[id]', params: { id: squad.id } });
      }}
      style={({ pressed }) => [styles.card, pressed && { opacity: 0.85, transform: [{ scale: 0.995 }] }]}
    >
      <View style={styles.cardTop}>
        <TickerBadge ticker={ticker} size={48} icon={iconOf(squad.stock.address)} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.cardTitle} numberOfLines={1}>
            {ticker} squad
          </Text>
          <Text style={styles.cardSub} numberOfLines={1}>
            {squad.stock.name ?? 'Tokenized stock on Base'}
          </Text>
        </View>
        <View style={[styles.chip, { backgroundColor: status.bg }]}>
          <Text style={styles.chipText}>{status.label}</Text>
        </View>
      </View>

      <View style={styles.rule} />

      <View style={styles.stats}>
        <Stat value={dollars(squad.seatPrice)} label="A seat" />
        <Stat value={`${squad.seatsTaken} of ${squad.seats}`} label="Seats taken" align="center" />
        <Stat value={cd.text} label="Closes in" align="right" tone={cd.urgent ? colors.down : undefined} />
      </View>

      <SeatBar seats={squad.seats} taken={squad.seatsTaken} />
    </Pressable>
  );
}

function Stat({ value, label, align = 'left', tone }: { value: string; label: string; align?: 'left' | 'center' | 'right'; tone?: string }) {
  const alignItems = align === 'left' ? 'flex-start' : align === 'center' ? 'center' : 'flex-end';
  return (
    <View style={[styles.stat, { alignItems }]}>
      <Text style={[styles.statValue, tone ? { color: tone } : null]} numberOfLines={1}>
        {value}
      </Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  head: { marginHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontFamily: fonts.extrabold, fontSize: 34, letterSpacing: tracking(-4, 34), color: colors.fg },
  headRight: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  add: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.goldSoft },

  filters: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 14, gap: 8 },
  filter: { height: 42, paddingHorizontal: 18, borderRadius: 21, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.07)' },
  filterOn: { backgroundColor: colors.pill },
  filterNear: { borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.14)', backgroundColor: 'transparent' },
  filterText: { fontFamily: fonts.semibold, fontSize: 14.5, color: colors.subtle },

  search: {
    marginHorizontal: 20,
    height: 54,
    paddingHorizontal: 18,
    borderRadius: 27,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.06)',
  },
  searchInput: { flex: 1, height: '100%', fontFamily: fonts.medium, fontSize: 15.5, color: colors.fg },

  list: { marginHorizontal: 20, marginTop: 18 },
  count: { marginBottom: 12, marginLeft: 4, fontFamily: fonts.medium, fontSize: 13, color: colors.mute },

  card: { padding: 16, paddingBottom: 14, borderRadius: 24, backgroundColor: colors.card, marginBottom: 10, gap: 14 },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  cardTitle: { fontFamily: fonts.bold, fontSize: 17, letterSpacing: tracking(-1.2, 17), color: colors.fg },
  cardSub: { marginTop: 2, fontFamily: fonts.medium, fontSize: 13.5, color: colors.mute },
  chip: { height: 26, paddingHorizontal: 11, borderRadius: 13, justifyContent: 'center' },
  chipText: { fontFamily: fonts.bold, fontSize: 12, color: colors.ink },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.09)' },
  stats: { flexDirection: 'row' },
  stat: { flex: 1, gap: 2 },
  statValue: { fontFamily: fonts.semibold, fontSize: 15, color: colors.fg, fontVariant: ['tabular-nums'] },
  statLabel: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.mute },

  empty: { alignItems: 'center', gap: 10, paddingVertical: 40 },
  emptyTitle: { fontFamily: fonts.extrabold, fontSize: 19, letterSpacing: tracking(-2, 19), color: colors.fg },
  note: { textAlign: 'center', fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, color: colors.mute, paddingHorizontal: 16 },
  emptyBtn: { marginTop: 6, height: 44, paddingHorizontal: 20, borderRadius: 22, justifyContent: 'center', backgroundColor: colors.pill },
  emptyBtnText: { fontFamily: fonts.bold, fontSize: 14.5, color: colors.ink },
});
