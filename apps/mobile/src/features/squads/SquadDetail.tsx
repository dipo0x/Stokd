import { useStockIcons } from '@/features/stocks/useStockIcons';
import { useStockNames } from '@/lib/stockNames';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, Share, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Person } from '@/features/avatars/Person';
import { tickerOf } from '@/features/home/format';
import { dollars, formatShares } from '@/features/home/numbers';
import { paletteFor } from '@/features/home/TickerBadge';
import { pickPeople } from '@/features/search/picker';
import { PrimaryButton } from '@/components/PrimaryButton';
import { useSquadWallet } from '@/features/squads/useSquadWallet';
import { fetchSquadFill } from '@/lib/api';
import { useQuery } from '@/lib/cache';
import { ensureCanTrade, useTradeGate } from '@/lib/eligibility';
import { TradeBlocked } from '@/features/residence/TradeBlocked';
import { t as tr, useT, type Key } from '@/lib/i18n';
import { fillCall, refundCall, signedFillCall } from '@/lib/squadChain';
import { isUserCancel, sendBaseCalls } from '@/lib/wallet';
import { unlockWithBiometrics } from '@/lib/unlock';
import { queries } from '@/lib/queries';
import { colors, fonts, tracking } from '@/theme';

import { SeatRing } from './SeatRing';
import { SquadChatSection } from './SquadChat';
import { useCountdown } from './useCountdown';
import { useNow } from '@/lib/useNow';

export function SquadDetail() {
  useStockNames();
  const t = useT();
  const now = useNow();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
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
  const cd = useCountdown(data?.squad.deadline);
  const urgent = cd.urgent;
  // Joining and buying are closed to US persons; the notice replaces those buttons, refunds stay.
  const gate = useTradeGate('squads');

  if (!data) {
    return (
      <View style={styles.root}>
        <ScreenHeader title={t('squads.detail.loadingTitle')} />
        <Text style={styles.center}>{error ? t('squads.detail.loadFail') : t('squads.loading')}</Text>
        {error && (
          <Text accessibilityRole="button" onPress={load} style={styles.retry}>
            {t('squads.tryAgain')}
          </Text>
        )}
      </View>
    );
  }

  const { squad, members } = data;
  const ticker = tickerOf(squad);
  const stockIcon = iconOf(squad.stock.address);
  const p = paletteFor(ticker);
  const filled = squad.status === 'filled';
  const pot = BigInt(squad.seatPrice) * BigInt(squad.seats);
  const openSeats = Math.max(0, squad.seats - members.length);

  const mine = !!address && members.some((m) => m.address.toLowerCase() === address.toLowerCase());
  const deadlinePassed = new Date(squad.deadline).getTime() < now;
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
      Alert.alert(tr('squads.done'), done);
    } catch (err) {
      if (!isUserCancel(err)) Alert.alert(tr('squads.failTitle'), err instanceof Error ? err.message : tr('squads.failBody'));
    } finally {
      setActing(false);
    }
  };

  const fill = async () => {
    if (!(await ensureCanTrade('squads'))) return;
    return act(async () => {
      if (!cfg?.testnet) {
        // Mainnet: the server fetches a fresh router quote and signs its floor; the contract checks that signature.
        const signed = await fetchSquadFill(squad.id);
        await sendBaseCalls([signedFillCall(cfg!, signed)], cfg!.squadChainId);
        return;
      }
      // On the testnet each stock is a stand-in token; price it from the real stock with the same symbol.
      const symbol = Object.entries(cfg?.testStocks ?? {}).find(([, a]) => a.toLowerCase() === squad.stock.address.toLowerCase())?.[0];
      const real = (stocksQuery.data ?? []).find((x) => x.symbol === (symbol ?? squad.stock.symbol));
      const price = Number(real?.price?.value);
      await sendBaseCalls([fillCall(cfg!, squad.id, squad.stock.address, pot, squad.stock.decimals ?? 18, price)], cfg!.squadChainId);
    }, tr('squads.detail.filledDone'));
  };

  const refund = () => act(() => sendBaseCalls([refundCall(cfg!, squad.id)], cfg!.squadChainId).then(() => undefined), tr('squads.detail.refundedDone'));

  const invite = () => {
    pickPeople((handles) => setInvited(handles), invited);
    router.push({ pathname: '/search', params: { mode: 'pick' } });
  };

  const step = filled ? 3 : squad.status === 'refunded' ? 0 : isFull ? 2 : 1;
  const steps: Key[] = ['squads.detail.step.open', 'squads.detail.step.full', 'squads.detail.step.bought'];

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
        contentContainerStyle={{ paddingBottom: insets.bottom + 130 }}
      >
        <ScreenHeader
          title={t('squads.card.title', { ticker })}
          right={
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('squads.detail.share')}
              hitSlop={8}
              onPress={() => Share.share({ message: t('squads.detail.shareMessage', { ticker, n: openSeats }) })}
              style={styles.iconBtn}
            >
              <Icon name="share" size={20} color={colors.fg} />
            </Pressable>
          }
        />

        <View style={styles.hero}>
          <SeatRing ticker={ticker} icon={stockIcon} seats={squad.seats} taken={members.length} size={Math.min(width - 80, 270)} people={members.map((m) => m.avatar)} />
          <Text style={styles.heroTitle}>{squad.stock.name ?? ticker}</Text>
          <View style={styles.chips}>
            <View style={styles.chip}>
              <Text style={styles.chipText}>{ticker}</Text>
            </View>
            <View style={[styles.chip, { backgroundColor: 'rgba(255,255,255,0.08)' }]}>
              <Text style={[styles.chipText, { color: filled ? colors.up : squad.status === 'refunded' ? colors.mute : urgent ? colors.down : colors.subtle }]}>
                {filled
                  ? t('squads.detail.filled')
                  : squad.status === 'refunded'
                    ? t('squads.detail.refunded')
                    : cd.ended
                      ? t('squads.detail.closed')
                      : t('squads.detail.closesIn', { time: cd.text })}
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.stats}>
          <Stat value={dollars(squad.seatPrice)} label={t('squads.detail.perSeat')} />
          <View style={styles.rule} />
          <Stat value={dollars(pot)} label={t('squads.detail.totalBuy')} />
          <View style={styles.rule} />
          <Stat value={`${openSeats}`} label={openSeats === 1 ? t('squads.detail.seatLeft.one') : t('squads.detail.seatLeft.other')} />
        </View>

        {squad.status !== 'refunded' && (
          <View style={styles.steps}>
            {steps.map((label, i) => {
              const done = i < step;
              const now = i === step - 1 && !filled;
              return (
                <View key={label} style={styles.stepWrap}>
                  <View style={[styles.stepDot, done && { backgroundColor: p.from, borderColor: p.from }, now && { shadowColor: p.from, shadowOpacity: 0.9, shadowRadius: 8, shadowOffset: { width: 0, height: 0 } }]}>
                    {done && <Icon name="check" size={10} color={colors.ink} strokeWidth={3} />}
                  </View>
                  <Text style={[styles.stepLabel, done && { color: colors.fg }]}>{t(label)}</Text>
                  {i < steps.length - 1 && <View style={[styles.stepLine, i < step - 1 && { backgroundColor: p.from }]} />}
                </View>
              );
            })}
          </View>
        )}

        <Text style={styles.h2}>{t('squads.detail.theSquad')}</Text>
        <View style={styles.list}>
          {members.map((m, i) => (
            <Pressable
              key={m.address}
              accessibilityRole="button"
              accessibilityLabel={t('squads.detail.memberA11y', { name: m.handle ?? t('squads.detail.member') })}
              disabled={!m.handle}
              onPress={() => {
                Haptics.selectionAsync();
                router.push({ pathname: '/u/[handle]', params: { handle: m.handle! } });
              }}
              style={({ pressed }) => [styles.member, pressed && { opacity: 0.75 }]}
            >
              <View style={[styles.avatarRing, { borderColor: p.from }]}>
                <Person avatar={m.avatar} size={42} />
              </View>
              <View style={styles.memberText}>
                <Text style={styles.memberName} numberOfLines={1}>
                  @{m.handle ?? `${m.address.slice(0, 6)}…`}
                  {i === 0 && <Text style={styles.host}>{`  ${t('squads.detail.host')}`}</Text>}
                  {!!address && m.address.toLowerCase() === address.toLowerCase() && <Text style={styles.you}>{`  ${t('squads.detail.you')}`}</Text>}
                </Text>
                <Text style={styles.memberNote}>{t('squads.detail.paid', { amount: dollars(m.amount) })}</Text>
              </View>
              <View style={styles.holding}>
                <Text style={[styles.holdingValue, !filled && { color: colors.subtle }]}>
                  {filled ? `${formatShares(m.shares, squad.stock.decimals)} ${ticker}` : t('squads.detail.in')}
                </Text>
                <Text style={styles.memberNote}>{filled ? t('squads.detail.holding') : t('squads.detail.seatPaid')}</Text>
              </View>
            </Pressable>
          ))}

          {!filled &&
            Array.from({ length: Math.min(openSeats, 5) }, (_, i) => (
              <Pressable key={`open-${i}`} accessibilityRole="button" onPress={invite} style={({ pressed }) => [styles.member, styles.openSeat, pressed && { opacity: 0.7 }]}>
                <View style={styles.openCircle}>
                  <Icon name="plus" size={16} color={p.from} strokeWidth={2.6} />
                </View>
                <View style={styles.memberText}>
                  <Text style={styles.memberName}>{t('squads.detail.openSeat')}</Text>
                  <Text style={styles.memberNote}>
                    {i === 0 && invited.length > 0
                      ? t('squads.detail.invited', { n: invited.length, handles: `@${invited.join(', @')}` })
                      : t('squads.detail.tapToInvite')}
                  </Text>
                </View>
              </Pressable>
            ))}
          {!filled && openSeats > 5 && <Text style={styles.more}>{t('squads.detail.moreOpen', { n: openSeats - 5 })}</Text>}
        </View>

        <SquadChatSection data={data} />
      </ScrollView>

      {(canJoin || canFill || canRefund) && (
        <View style={[styles.actionBar, { paddingBottom: insets.bottom + 12 }]}>
          {gate.blocked && (canJoin || canFill) && <TradeBlocked reason={gate.blocked} />}
          {canJoin && !gate.blocked && (
            <PrimaryButton
              layout="center"
              label={t('squads.detail.takeSeat', { price: dollars(squad.seatPrice) })}
              onPress={() => void gate.run(() => router.push({ pathname: '/squad/join/[id]', params: { id: squad.id } }))}
            />
          )}
          {canFill && !gate.blocked && <PrimaryButton layout="center" label={t('squads.detail.buyNow')} loading={acting} onPress={fill} />}
          {canRefund && !canFill && <PrimaryButton layout="center" label={t('squads.detail.payBack')} loading={acting} onPress={refund} />}
        </View>
      )}
    </View>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  center: { marginTop: 80, textAlign: 'center', fontFamily: fonts.medium, fontSize: 15, color: colors.mute },
  actionBar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 20, paddingTop: 14, backgroundColor: 'rgba(12,11,10,0.92)', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.08)' },
  retry: { marginTop: 14, textAlign: 'center', fontFamily: fonts.bold, fontSize: 15, color: colors.goldSoft },
  iconBtn: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.07)' },

  hero: { alignItems: 'center', marginTop: 14, gap: 14 },
  heroTitle: { fontFamily: fonts.extrabold, fontSize: 26, letterSpacing: tracking(-3, 26), color: colors.fg, textAlign: 'center', paddingHorizontal: 24 },
  chips: { flexDirection: 'row', gap: 8 },
  chip: { height: 30, paddingHorizontal: 13, borderRadius: 15, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  chipText: { fontFamily: fonts.bold, fontSize: 13, color: colors.subtle, fontVariant: ['tabular-nums'] },

  stats: { marginHorizontal: 20, marginTop: 24, paddingVertical: 16, flexDirection: 'row', alignItems: 'center', borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.1)' },
  stat: { flex: 1, alignItems: 'center', gap: 3 },
  statValue: { fontFamily: fonts.extrabold, fontSize: 20, letterSpacing: tracking(-2.5, 20), color: colors.fg },
  statLabel: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.mute },
  rule: { width: StyleSheet.hairlineWidth, height: 30, backgroundColor: 'rgba(255,255,255,0.14)' },

  steps: { marginHorizontal: 28, marginTop: 22, flexDirection: 'row', alignItems: 'center' },
  stepWrap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  stepDot: { width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'rgba(255,255,255,0.2)' },
  stepLabel: { fontFamily: fonts.semibold, fontSize: 12.5, color: colors.mute },
  stepLine: { flex: 1, height: 2, borderRadius: 1, backgroundColor: 'rgba(255,255,255,0.12)' },

  h2: { marginHorizontal: 20, marginTop: 30, fontFamily: fonts.extrabold, fontSize: 20, letterSpacing: tracking(-2.5, 20), color: colors.fg },
  list: { marginHorizontal: 20, marginTop: 12, gap: 8 },
  member: { padding: 12, flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 22, backgroundColor: colors.card, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.07)' },
  avatarRing: { width: 50, height: 50, borderRadius: 25, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  memberText: { flex: 1, gap: 2 },
  memberName: { fontFamily: fonts.bold, fontSize: 16, letterSpacing: tracking(-0.5, 16), color: colors.fg },
  host: { fontFamily: fonts.bold, fontSize: 10, letterSpacing: 0.8, color: colors.goldSoft },
  you: { fontFamily: fonts.bold, fontSize: 10, letterSpacing: 0.8, color: colors.up },
  memberNote: { fontFamily: fonts.medium, fontSize: 13, color: colors.mute },
  holding: { alignItems: 'flex-end', gap: 2 },
  holdingValue: { fontFamily: fonts.bold, fontSize: 15, color: colors.up },
  openSeat: { borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.2)', backgroundColor: 'transparent' },
  openCircle: { width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.22)' },
  more: { textAlign: 'center', marginTop: 4, fontFamily: fonts.medium, fontSize: 13, color: colors.mute },
});
