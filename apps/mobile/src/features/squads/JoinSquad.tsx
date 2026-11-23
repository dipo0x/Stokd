import { useStockIcons } from '@/features/stocks/useStockIcons';
import { useStockNames } from '@/lib/stockNames';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import * as Haptics from 'expo-haptics';
import { Alert, Linking, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { PrimaryButton } from '@/components/PrimaryButton';
import { ScreenHeader } from '@/components/ScreenHeader';
import { dollars } from '@/features/home/numbers';
import { splitDollars, tickerOf, timeLeft } from '@/features/home/format';
import { TickerBadge } from '@/features/home/TickerBadge';
import { useSquadWallet } from '@/features/squads/useSquadWallet';
import { pickPeople } from '@/features/search/picker';
import { searchUsers } from '@/lib/api';
import { ensureCanTrade } from '@/lib/eligibility';
import { joinCalls } from '@/lib/squadChain';
import { isUserCancel, sendBaseCalls } from '@/lib/wallet';
import { useQuery } from '@/lib/cache';
import { t as tr, useT } from '@/lib/i18n';
import { syncPush } from '@/lib/push';
import { queries } from '@/lib/queries';
import { unlockWithBiometrics } from '@/lib/unlock';
import { colors, fonts, tracking } from '@/theme';

/** Confirm a seat in a squad: what you pay, what it gets you, then Face ID. */
export function JoinSquad() {
  useStockNames();
  const t = useT();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const squadQuery = useQuery(queries.squad(String(id)));
  const { cfg, address, balance: chainBalance, refresh: refreshWallet } = useSquadWallet();
  const [friend, setFriend] = useState<{ handle: string; address: string } | null>(null);
  const iconOf = useStockIcons();
  const [cover, setCover] = useState(false);
  const [busy, setBusy] = useState(false);

  const squad = squadQuery.data?.squad ?? null;
  if (!squad) {
    return (
      <View style={styles.root}>
        <ScreenHeader title={t('squads.join.title')} />
        <Text style={styles.center}>{squadQuery.error ? t('squads.detail.loadFail') : t('squads.loading')}</Text>
      </View>
    );
  }

  const ticker = tickerOf(squad);
  const stockIcon = iconOf(squad.stock.address);
  const seats = cover ? 2n : 1n;
  const pay = splitDollars((BigInt(squad.seatPrice) * seats).toString());
  const balance = chainBalance === null ? null : chainBalance.toString();
  const short = chainBalance !== null && chainBalance < BigInt(squad.seatPrice) * seats;

  // Covering a seat needs the friend's wallet: pick them on the search screen and look up their address.
  const toggleCover = (on: boolean) => {
    if (!on) {
      setCover(false);
      setFriend(null);
      return;
    }
    pickPeople(async (handles) => {
      const handle = handles[0];
      if (!handle) return;
      const found = (await searchUsers(handle).catch(() => [])).find((u) => u.handle?.toLowerCase() === handle.toLowerCase());
      if (!found) return Alert.alert(tr('squads.join.notFoundTitle'), tr('squads.join.notFoundBody', { handle }));
      setFriend({ handle, address: found.address });
      setCover(true);
    });
    router.push({ pathname: '/search', params: { mode: 'pick' } });
  };

  const confirm = async () => {
    if (busy || !cfg || !address) return;
    if (!(await ensureCanTrade('squads'))) return;
    if (!(await unlockWithBiometrics())) return;
    setBusy(true);
    try {
      const calls = await joinCalls(cfg, address, squad.id, BigInt(squad.seatPrice), cover ? friend?.address : undefined);
      await sendBaseCalls(calls, cfg.squadChainId);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      // In a squad: worth being told when it fills, so this is when the notification prompt shows.
      void syncPush({ ask: true });
      await Promise.all([squadQuery.refresh(), refreshWallet()]);
      Alert.alert(tr('squads.join.inTitle'), cover && friend ? tr('squads.join.inBoth', { handle: friend.handle }) : tr('squads.join.inBody'));
      router.replace({ pathname: '/squad/[id]', params: { id: squad.id } });
    } catch (err) {
      if (!isUserCancel(err)) Alert.alert(tr('squads.join.failTitle'), err instanceof Error ? err.message : tr('squads.failBody'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.root}>
      <ScreenHeader title={t('squads.join.title')} />
      <View style={styles.body}>
        <View style={styles.stock}>
          <TickerBadge ticker={ticker} size={48} icon={stockIcon} />
          <View style={{ flex: 1 }}>
            <Text style={styles.stockName}>{t('squads.card.title', { ticker })}</Text>
            <Text style={styles.stockSub}>{t('squads.join.sub', { taken: squad.seatsTaken, seats: squad.seats, time: timeLeft(squad.deadline) })}</Text>
          </View>
        </View>

        <Text style={styles.youPay}>{t('squads.join.youPay')}</Text>
        <Text style={styles.amount}>
          ${pay.whole}
          <Text style={styles.cents}>.{pay.cents}</Text>
        </Text>
        <Text style={[styles.balance, short && { color: colors.down }]}>
          {balance === null
            ? ' '
            : t(short ? 'squads.join.balanceShort' : 'squads.join.balance', { amount: `${splitDollars(balance).whole}.${splitDollars(balance).cents}` })}
        </Text>
        {short && cfg?.testnet && (
          <Text style={styles.faucet} onPress={() => Linking.openURL('https://faucet.circle.com')}>
            {t('squads.join.faucet')}
          </Text>
        )}

        <View style={styles.lines}>
          <Line label={t('squads.join.seatPrice')} value={dollars(squad.seatPrice)} />
          <Line label={t('squads.join.youGet')} value={t('squads.join.splitEvenly', { ticker })} />
          <Line label={t('squads.join.networkFee')} value={t('squads.join.paidFromWallet')} last />
        </View>

        <View style={styles.cover}>
          <View style={{ flex: 1 }}>
            <Text style={styles.coverTitle}>{t('squads.join.coverTitle')}</Text>
            <Text style={styles.coverSub}>{friend ? t('squads.join.coverFor', { handle: friend.handle }) : t('squads.join.coverSub')}</Text>
          </View>
          <Switch value={cover} onValueChange={toggleCover} trackColor={{ true: colors.up, false: 'rgba(255,255,255,0.14)' }} />
        </View>
      </View>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
        <PrimaryButton
          label={t('squads.join.confirm')}
          layout="center"
          leading={<Icon name="faceId" size={22} color={colors.ink} strokeWidth={1.8} />}
          disabled={short || busy || !cfg || !address || (cover && !friend)}
          loading={busy}
          onPress={confirm}
        />
        <Text style={styles.fine} onPress={() => router.back()}>
          {t('squads.join.fine')}
        </Text>
      </View>
    </View>
  );
}

function Line({ label, value, last }: { label: string; value: string; last?: boolean }) {
  return (
    <View style={[styles.line, !last && styles.lineRule]}>
      <Text style={styles.lineLabel}>{label}</Text>
      <Text style={styles.lineValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  center: { marginTop: 80, textAlign: 'center', fontFamily: fonts.medium, fontSize: 15, color: colors.mute },
  body: { flex: 1, paddingHorizontal: 20, paddingTop: 16 },
  stock: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stockName: { fontFamily: fonts.bold, fontSize: 18, letterSpacing: tracking(-1.5, 18), color: colors.fg },
  stockSub: { marginTop: 1, fontFamily: fonts.medium, fontSize: 13.5, color: colors.mute },
  youPay: { marginTop: 36, fontFamily: fonts.medium, fontSize: 15, color: colors.mute },
  amount: { marginTop: 2, fontFamily: fonts.extrabold, fontSize: 56, letterSpacing: tracking(-5, 56), color: colors.fg },
  cents: { color: colors.dim },
  faucet: { marginTop: 6, fontFamily: fonts.semibold, fontSize: 13, color: colors.goldSoft },
  balance: { marginTop: 4, fontFamily: fonts.medium, fontSize: 14, color: colors.mute },
  lines: { marginTop: 32 },
  line: { height: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  lineRule: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.1)' },
  lineLabel: { fontFamily: fonts.medium, fontSize: 15, color: colors.mute },
  lineValue: { fontFamily: fonts.semibold, fontSize: 15, color: colors.fg },
  cover: { marginTop: 8, paddingTop: 18, flexDirection: 'row', alignItems: 'center', gap: 14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.1)' },
  coverTitle: { fontFamily: fonts.semibold, fontSize: 15, color: colors.fg },
  coverSub: { marginTop: 2, fontFamily: fonts.medium, fontSize: 13, color: colors.mute },
  footer: { paddingHorizontal: 20, gap: 12 },
  fine: { textAlign: 'center', fontFamily: fonts.medium, fontSize: 13, color: colors.mute },
});
