import { useStockIcons } from '@/features/stocks/useStockIcons';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import * as Haptics from 'expo-haptics';
import { Alert, Linking, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { PrimaryButton } from '@/components/PrimaryButton';
import { ScreenHeader } from '@/components/ScreenHeader';
import { dollars } from '@/features/home/numbers';
import { splitDollars, tickerOf } from '@/features/home/format';
import { paletteFor, TickerBadge } from '@/features/home/TickerBadge';
import { useSquadWallet } from '@/features/squads/useSquadWallet';
import { pickPeople } from '@/features/search/picker';
import { searchUsers } from '@/lib/api';
import { joinCalls } from '@/lib/squadChain';
import { isUserCancel, sendBaseCalls } from '@/lib/wallet';
import { useQuery } from '@/lib/cache';
import { queries } from '@/lib/queries';
import { unlockWithBiometrics } from '@/lib/unlock';
import { colors, fonts, tracking } from '@/theme';

/** Confirm a seat in a squad: what you pay, what it gets you, then Face ID. */
export function JoinSquad() {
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
        <ScreenHeader title="Join squad" />
        <Text style={styles.center}>{squadQuery.error ? 'Couldn’t load this squad.' : 'Loading…'}</Text>
      </View>
    );
  }

  const ticker = tickerOf(squad);
  const p = paletteFor(ticker);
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
      if (!found) return Alert.alert('Couldn’t find them', `@${handle} has no wallet on Stokd yet.`);
      setFriend({ handle, address: found.address });
      setCover(true);
    });
    router.push({ pathname: '/search', params: { mode: 'pick' } });
  };

  const confirm = async () => {
    if (busy || !cfg || !address) return;
    if (!(await unlockWithBiometrics())) return;
    setBusy(true);
    try {
      const calls = await joinCalls(cfg, address, squad.id, BigInt(squad.seatPrice), cover ? friend?.address : undefined);
      await sendBaseCalls(calls, cfg.squadChainId);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await Promise.all([squadQuery.refresh(), refreshWallet()]);
      Alert.alert('You’re in', cover && friend ? `You and @${friend.handle} have seats.` : 'Your seat is paid. You’ll get your stock when the squad fills.');
      router.replace({ pathname: '/squad/[id]', params: { id: squad.id } });
    } catch (err) {
      if (!isUserCancel(err)) Alert.alert('Couldn’t join', err instanceof Error ? err.message : 'Nothing was spent beyond network fees.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.root}>
      <View pointerEvents="none" style={[styles.tint, { backgroundImage: `linear-gradient(180deg, ${p.tint}, rgba(0,0,0,0))` }]} />
      <ScreenHeader title="Join squad" />
      <View style={styles.body}>
        <TickerBadge ticker={ticker} size={72} icon={stockIcon} />
        <Text style={styles.youPay}>You pay</Text>
        <Text style={styles.amount}>
          ${pay.whole}
          <Text style={styles.cents}>.{pay.cents}</Text>
        </Text>
        <Text style={styles.balance}>
          {balance === null ? ' ' : `Balance ${splitDollars(balance).whole}.${splitDollars(balance).cents} USDC`}
          {short ? ' · not enough' : ''}
        </Text>
        {short && cfg?.testnet && (
          <Text style={styles.faucet} onPress={() => Linking.openURL('https://faucet.circle.com')}>
            Get free test USDC at faucet.circle.com (pick Base Sepolia)
          </Text>
        )}

        <View style={styles.card}>
          <Line label="You get" value={`${ticker}c, split from the squad’s buy`} />
          <Line label="Seats in this squad" value={`${squad.seatsTaken}/${squad.seats}`} />
          <Line label="Seat price" value={dollars(squad.seatPrice)} />
          <Line label="Network fee" value="—" last />
        </View>

        <View style={styles.cover}>
          <View style={styles.coverIcon}>
            <Icon name="gift" size={22} color={colors.goldSoft} strokeWidth={1.8} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.coverTitle}>Cover a friend’s seat</Text>
            <Text style={styles.coverSub}>{friend ? `For @${friend.handle}` : 'Pick a friend and pay for their seat'}</Text>
          </View>
          <Switch value={cover} onValueChange={toggleCover} trackColor={{ true: colors.up, false: 'rgba(255,255,255,0.14)' }} />
        </View>
      </View>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
        <PrimaryButton
          label="Confirm with Face ID"
          layout="center"
          leading={<Icon name="faceId" size={22} color={colors.ink} strokeWidth={1.8} />}
          disabled={short || busy || !cfg || !address || (cover && !friend)}
          loading={busy}
          onPress={confirm}
        />
        <Text style={styles.fine} onPress={() => router.back()}>
          Refunded in full if the squad doesn’t fill.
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
  tint: { position: 'absolute', top: 0, left: 0, right: 0, height: 380 },
  center: { marginTop: 80, textAlign: 'center', fontFamily: fonts.medium, fontSize: 15, color: colors.mute },
  body: { flex: 1, paddingHorizontal: 20, paddingTop: 20, alignItems: 'center' },
  badge: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontFamily: fonts.extrabold, fontSize: 22, color: '#fff' },
  youPay: { marginTop: 10, fontFamily: fonts.medium, fontSize: 16, color: colors.mute },
  amount: { marginTop: 4, fontFamily: fonts.extrabold, fontSize: 68, letterSpacing: tracking(-5, 68), color: colors.fg },
  cents: { color: colors.dim },
  faucet: { marginTop: -16, marginBottom: 18, fontFamily: fonts.bold, fontSize: 13, color: colors.goldSoft },
  balance: { marginTop: 4, marginBottom: 24, fontFamily: fonts.medium, fontSize: 14, color: colors.mute },
  card: { alignSelf: 'stretch', paddingHorizontal: 18, borderRadius: 24, backgroundColor: colors.card },
  line: { height: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  lineRule: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.1)' },
  lineLabel: { fontFamily: fonts.medium, fontSize: 15, color: colors.mute },
  lineValue: { fontFamily: fonts.bold, fontSize: 15, color: colors.fg },
  cover: { alignSelf: 'stretch', marginTop: 14, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: 24, backgroundColor: colors.card },
  coverIcon: { width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.07)' },
  coverTitle: { fontFamily: fonts.bold, fontSize: 16, color: colors.fg },
  coverSub: { marginTop: 2, fontFamily: fonts.medium, fontSize: 13, color: colors.mute },
  footer: { paddingHorizontal: 20, gap: 12 },
  fine: { textAlign: 'center', fontFamily: fonts.medium, fontSize: 13, color: colors.mute },
});
