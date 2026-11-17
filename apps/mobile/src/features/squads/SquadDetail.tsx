import { useStockIcons } from '@/features/stocks/useStockIcons';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Person } from '@/features/avatars/Person';
import { dollars, formatShares } from '@/features/home/numbers';
import { timeLeft } from '@/features/home/format';
import { paletteFor, TickerBadge } from '@/features/home/TickerBadge';
import { pickPeople } from '@/features/search/picker';
import { PrimaryButton } from '@/components/PrimaryButton';
import { useSquadWallet } from '@/features/squads/useSquadWallet';
import { useQuery } from '@/lib/cache';
import { fillCall, refundCall } from '@/lib/squadChain';
import { isUserCancel, sendBaseCalls } from '@/lib/wallet';
import { unlockWithBiometrics } from '@/lib/unlock';
import { queries } from '@/lib/queries';
import { colors, fonts, tracking, vivid } from '@/theme';

export function SquadDetail() {
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const squadQuery = useQuery(queries.squad(String(id)));
  const data = squadQuery.data ?? null;
  const error = !!squadQuery.error;
  const load = squadQuery.refresh;
  const [refreshing, setRefreshing] = useState(false);
  const [invited, setInvited] = useState<string[]>([]);
  const iconOf = useStockIcons();
  const { cfg, address } = useSquadWallet();
  const stocksQuery = useQuery(queries.stocks());
  const [acting, setActing] = useState(false);

  if (!data) {
    return (
      <View style={styles.root}>
        <ScreenHeader title="Squad" />
        <Text style={styles.center}>{error ? 'Couldn’t load this squad.' : 'Loading…'}</Text>
        {error && (
          <Text accessibilityRole="button" onPress={load} style={styles.retry}>
            Try again
          </Text>
        )}
      </View>
    );
  }

  const { squad, members } = data;
  const ticker = (squad.stock.symbol ?? '?').replace(/c$/, '');
  const stockIcon = iconOf(squad.stock.address);
  const p = paletteFor(ticker);
  const filled = squad.status === 'filled';
  const pot = BigInt(squad.seatPrice) * BigInt(squad.seats);
  const openSeats = Math.max(0, squad.seats - members.length);

  const mine = !!address && members.some((m) => m.address.toLowerCase() === address.toLowerCase());
  const deadlinePassed = new Date(squad.deadline).getTime() < Date.now();
  const isFull = squad.seatsTaken >= squad.seats;
  const canJoin = squad.status === 'open' && !mine && !isFull && !deadlinePassed;
  const canFill = squad.status === 'open' && isFull && mine;
  const canRefund = squad.status === 'open' && deadlinePassed && members.length > 0;

  const act = async (job: () => Promise<void>, done: string) => {
    if (acting || !cfg) return;
    if (!(await unlockWithBiometrics())) return;
    setActing(true);
    try {
      await job();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await load();
      Alert.alert('Done', done);
    } catch (err) {
      if (!isUserCancel(err)) Alert.alert('That didn’t go through', err instanceof Error ? err.message : 'Nothing was spent beyond network fees.');
    } finally {
      setActing(false);
    }
  };

  const fill = () =>
    act(async () => {
      // On the testnet each stock is a stand-in token; price it from the real stock with the same symbol.
      const symbol = Object.entries(cfg?.testStocks ?? {}).find(([, a]) => a.toLowerCase() === squad.stock.address.toLowerCase())?.[0];
      const real = (stocksQuery.data ?? []).find((x) => x.symbol === (symbol ?? squad.stock.symbol));
      const price = Number(real?.price?.value);
      await sendBaseCalls([fillCall(cfg!, squad.id, squad.stock.address, pot, squad.stock.decimals ?? 18, price)], cfg!.squadChainId);
    }, 'The squad bought its stock and sent everyone their share.');

  const refund = () => act(() => sendBaseCalls([refundCall(cfg!, squad.id)], cfg!.squadChainId).then(() => undefined), 'Everyone’s seat was paid back.');

  const invite = () => {
    pickPeople((handles) => setInvited(handles), invited);
    router.push({ pathname: '/search', params: { mode: 'pick' } });
  };

  return (
    <View style={styles.root}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={colors.mute}
            onRefresh={async () => {
              setRefreshing(true);
              await load();
              setRefreshing(false);
            }}
          />
        }
        contentContainerStyle={{ paddingBottom: insets.bottom + 120 }}
      >
        <ScreenHeader
          title={`${ticker}c squad`}
          right={
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Share squad"
              hitSlop={8}
              onPress={() => Share.share({ message: `Join my ${ticker}c squad on Stokd. ${openSeats} seats left.` })}
              style={styles.iconBtn}
            >
              <Icon name="share" size={20} color={colors.fg} />
            </Pressable>
          }
        />

        <View style={[styles.hero, { backgroundImage: `linear-gradient(160deg, ${p.from}55, ${p.to}22 45%, #1A1917 85%)` }]}>
          <View style={styles.heroTop}>
            <TickerBadge ticker={ticker} size={58} icon={stockIcon} />
            <View style={styles.heroText}>
              <Text style={styles.heroTitle}>{squad.stock.name ?? ticker}</Text>
              <Text style={styles.heroSub}>{squad.stock.symbol}</Text>
            </View>
            <View style={[styles.status, { backgroundColor: filled ? 'rgba(110,231,183,0.18)' : 'rgba(255,200,87,0.18)' }]}>
              <Text style={[styles.statusText, { color: filled ? vivid.mint : vivid.amber }]}>
                {filled ? 'Filled' : squad.status === 'refunded' ? 'Refunded' : timeLeft(squad.deadline)}
              </Text>
            </View>
          </View>

          <View style={styles.stats}>
            <View style={styles.stat}>
              <Text style={styles.statValue}>{dollars(squad.seatPrice)}</Text>
              <Text style={styles.statLabel}>per seat</Text>
            </View>
            <View style={styles.stat}>
              <Text style={styles.statValue}>{dollars(pot)}</Text>
              <Text style={styles.statLabel}>total buy</Text>
            </View>
            <View style={styles.stat}>
              <Text style={styles.statValue}>
                {members.length}/{squad.seats}
              </Text>
              <Text style={styles.statLabel}>seats</Text>
            </View>
          </View>

          <View style={styles.track}>
            <View style={[styles.fill, { width: `${(members.length / squad.seats) * 100}%`, backgroundColor: p.from }]} />
          </View>
        </View>

        <Text style={styles.h2}>In this squad</Text>
        <View style={styles.list}>
          {members.map((m) => (
            <Pressable
              key={m.address}
              accessibilityRole="button"
              accessibilityLabel={`${m.handle ?? 'Member'}'s portfolio`}
              disabled={!m.handle}
              onPress={() => {
                Haptics.selectionAsync();
                router.push({ pathname: '/u/[handle]', params: { handle: m.handle! } });
              }}
              style={({ pressed }) => [styles.member, pressed && { opacity: 0.75 }]}
            >
              <Person avatar={m.avatar} size={46} />
              <View style={styles.memberText}>
                <Text style={styles.memberName}>@{m.handle ?? `${m.address.slice(0, 6)}…`}</Text>
                <Text style={styles.memberNote}>Paid {dollars(m.amount)}</Text>
              </View>
              <View style={styles.holding}>
                <Text style={styles.holdingValue}>
                  {filled ? `${formatShares(m.shares, squad.stock.decimals)} ${squad.stock.symbol ?? ''}` : 'Waiting'}
                </Text>
                <Text style={styles.memberNote}>{filled ? 'Holding' : 'Buy not made yet'}</Text>
              </View>
              <Icon name="chevronRight" size={18} color={colors.mute} />
            </Pressable>
          ))}

          {!filled &&
            Array.from({ length: Math.min(openSeats, 5) }, (_, i) => (
              <Pressable key={`open-${i}`} accessibilityRole="button" onPress={invite} style={[styles.member, styles.openSeat]}>
                <View style={styles.openCircle}>
                  <Icon name="plus" size={14} color={vivid.violet} strokeWidth={2.6} />
                </View>
                <View style={styles.memberText}>
                  <Text style={styles.memberName}>Open seat</Text>
                  <Text style={styles.memberNote}>
                    {i === 0 && invited.length > 0 ? `${invited.length} invited: @${invited.join(', @')}` : 'Tap to invite someone'}
                  </Text>
                </View>
              </Pressable>
            ))}
        </View>
      </ScrollView>

      {(canJoin || canFill || canRefund) && (
        <View style={[styles.actionBar, { paddingBottom: insets.bottom + 12 }]}>
          {canJoin && (
            <PrimaryButton
              layout="center"
              label={`Join for ${dollars(squad.seatPrice)}`}
              onPress={() => router.push({ pathname: '/squad/join/[id]', params: { id: squad.id } })}
            />
          )}
          {canFill && <PrimaryButton layout="center" label="Buy now for the squad" loading={acting} onPress={fill} />}
          {canRefund && !canFill && <PrimaryButton layout="center" label="Pay everyone back" loading={acting} onPress={refund} />}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  center: { marginTop: 80, textAlign: 'center', fontFamily: fonts.medium, fontSize: 15, color: colors.mute },
  actionBar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 20, paddingTop: 12, backgroundColor: colors.bg },
  retry: { marginTop: 14, textAlign: 'center', fontFamily: fonts.bold, fontSize: 15, color: vivid.violet },
  iconBtn: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.07)',
  },
  hero: { marginHorizontal: 20, marginTop: 12, padding: 20, gap: 22, borderRadius: 30, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.1)' },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  heroText: { flex: 1, gap: 2 },
  heroTitle: { fontFamily: fonts.extrabold, fontSize: 22, letterSpacing: tracking(-3, 22), color: colors.fg },
  heroSub: { fontFamily: fonts.medium, fontSize: 14, color: colors.body },
  status: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  statusText: { fontFamily: fonts.bold, fontSize: 13 },
  stats: { flexDirection: 'row' },
  stat: { flex: 1, gap: 3 },
  statValue: { fontFamily: fonts.extrabold, fontSize: 20, letterSpacing: tracking(-2.5, 20), color: colors.fg },
  statLabel: { fontFamily: fonts.medium, fontSize: 13, color: colors.body },
  track: { height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.1)' },
  fill: { height: 8, borderRadius: 4 },
  h2: { marginHorizontal: 20, marginTop: 28, fontFamily: fonts.extrabold, fontSize: 22, letterSpacing: tracking(-3, 22), color: colors.fg },
  list: { marginHorizontal: 20, marginTop: 10, gap: 8 },
  member: {
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 22,
    backgroundColor: colors.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.07)',
  },
  memberText: { flex: 1, gap: 2 },
  memberName: { fontFamily: fonts.bold, fontSize: 16, letterSpacing: tracking(-0.5, 16), color: colors.fg },
  memberNote: { fontFamily: fonts.medium, fontSize: 13, color: colors.mute },
  holding: { alignItems: 'flex-end', gap: 2 },
  holdingValue: { fontFamily: fonts.bold, fontSize: 15, color: vivid.mint },
  openSeat: { borderStyle: 'dashed', borderColor: 'rgba(139,124,255,0.5)', backgroundColor: 'rgba(139,124,255,0.06)' },
  openCircle: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(139,124,255,0.16)',
  },
});
