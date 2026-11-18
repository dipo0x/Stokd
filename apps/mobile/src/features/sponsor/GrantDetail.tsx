import * as Haptics from 'expo-haptics';
import * as WebBrowser from 'expo-web-browser';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PrimaryButton } from '@/components/PrimaryButton';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Person } from '@/features/avatars/Person';
import { dollars, formatShares } from '@/features/home/numbers';
import { TickerBadge } from '@/features/home/TickerBadge';
import { useSquadWallet } from '@/features/squads/useSquadWallet';
import { ago } from '@/features/stocks/detail/fmt';
import { toUnits, USDC_DECIMALS } from '@/features/stocks/trade/units';
import { fetchAllowanceSwap, type AllowanceStock, type RequestView } from '@/lib/api';
import { approveCall, cancelCall, closeCall, declineCall, topUpCalls, withdrawCall } from '@/lib/allowanceChain';
import { useQuery } from '@/lib/cache';
import { queries } from '@/lib/queries';
import { unlockWithBiometrics } from '@/lib/unlock';
import { isUserCancel, sendBaseCalls } from '@/lib/wallet';
import { colors, fonts, tracking } from '@/theme';

import { hasPerBuyCap, hasWeeklyCap, nameOf, toInvestNow } from './allowance';

const tickerOf = (s: AllowanceStock) => (s.symbol ?? `${s.address.slice(0, 6)}…`).replace(/c$/, '');

type Sheet = 'topUp' | 'withdraw' | null;

/** One grant, for the person who funds it and the person who spends it. */
export function GrantDetail() {
  const insets = useSafeAreaInsets();
  const { grantId } = useLocalSearchParams<{ grantId: string }>();
  const query = useQuery(queries.allowance(String(grantId)));
  const grant = query.data ?? null;
  const me = useQuery(queries.me()).data ?? null;
  const { cfg, address, balance: walletUsdc, refresh: refreshWallet } = useSquadWallet();
  const list = useQuery(queries.myAllowances());
  const [refreshing, setRefreshing] = useState(false);
  const [acting, setActing] = useState<string | null>(null);
  const [sheet, setSheet] = useState<Sheet>(null);

  if (!grant) {
    return (
      <View style={styles.root}>
        <ScreenHeader title="Funding" />
        <Text style={styles.center}>{query.error ? 'Couldn’t load this grant yet.' : 'Loading…'}</Text>
        {!!query.error && (
          <Text accessibilityRole="button" onPress={query.refresh} style={styles.retry}>
            Try again
          </Text>
        )}
      </View>
    );
  }

  const myAddress = (address ?? me?.address ?? '').toLowerCase();
  const sponsor = myAddress === grant.sponsor.address.toLowerCase();
  const other = sponsor ? grant.member : grant.sponsor;
  const balance = BigInt(grant.balance);
  const weeklyCap = BigInt(grant.weeklyCap);
  const remaining = hasWeeklyCap(grant) ? BigInt(grant.remainingThisWeek) : null;
  const spent = BigInt(grant.spentThisWeek);
  // Thin bar: share of this week's cap still open. No cap: the bar reads as full.
  const share = remaining !== null && weeklyCap > 0n ? Number((remaining * 1000n) / weeklyCap) / 1000 : 1;
  const pending = grant.requests.filter((r) => r.status === 'pending');
  const settled = grant.requests.filter((r) => r.status !== 'pending');

  const reload = async () => {
    await Promise.all([query.refresh(), list.refresh()]);
    refreshWallet();
  };

  const act = async (id: string, job: () => Promise<unknown>, done?: string) => {
    if (acting || !cfg) return;
    if (!(await unlockWithBiometrics())) return;
    setActing(id);
    try {
      await job();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await reload();
      if (done) Alert.alert('Done', done);
    } catch (err) {
      if (!isUserCancel(err)) Alert.alert('That didn’t go through', err instanceof Error ? err.message : 'Nothing was spent beyond network fees.');
    } finally {
      setActing(null);
    }
  };

  const approve = (r: RequestView) =>
    act(`approve:${r.requestId}`, async () => {
      const swap = await fetchAllowanceSwap(grant.grantId, r.stock.address, r.amount);
      await sendBaseCalls([approveCall(cfg!, r.requestId, BigInt(swap.minOut), swap.swapData)], cfg!.squadChainId);
    });
  const decline = (r: RequestView) => act(`decline:${r.requestId}`, () => sendBaseCalls([declineCall(cfg!, r.requestId)], cfg!.squadChainId));
  const cancel = (r: RequestView) => act(`cancel:${r.requestId}`, () => sendBaseCalls([cancelCall(cfg!, r.requestId)], cfg!.squadChainId));

  const topUp = (amount: bigint) =>
    act('topUp', async () => sendBaseCalls(await topUpCalls(cfg!, address!, grant.grantId, amount), cfg!.squadChainId), `${dollars(amount)} added for ${nameOf(grant.member)}.`);
  const withdraw = (amount: bigint) =>
    act('withdraw', () => sendBaseCalls([withdrawCall(cfg!, grant.grantId, amount)], cfg!.squadChainId), `${dollars(amount)} is back in your wallet.`);
  const close = () =>
    Alert.alert(
      'Close this grant?',
      `${dollars(balance)} comes back to your wallet, pending requests are cancelled, and ${nameOf(grant.member)} can’t buy with it any more. Stock they already bought stays theirs.`,
      [
        { text: 'Keep it', style: 'cancel' },
        { text: 'Close', style: 'destructive', onPress: () => act('close', () => sendBaseCalls([closeCall(cfg!, grant.grantId)], cfg!.squadChainId), 'The grant is closed.') },
      ],
    );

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
              await reload();
              setRefreshing(false);
            }}
          />
        }
        contentContainerStyle={{ paddingBottom: insets.bottom + (sponsor && !grant.closed ? 110 : 30) }}
      >
        <ScreenHeader title={sponsor ? 'You fund' : 'Funded by'} />

        <View style={styles.hero}>
          <Pressable
            accessibilityRole="button"
            disabled={!other.handle}
            onPress={() => router.push({ pathname: '/u/[handle]', params: { handle: other.handle! } })}
            style={styles.who}
          >
            <Person avatar={other.avatar} size={56} />
            <Text style={styles.whoName}>{nameOf(other)}</Text>
          </Pressable>
          <Text style={styles.balance}>{dollars(balance)}</Text>
          <Text style={styles.balanceNote}>
            {grant.closed ? 'Closed' : sponsor ? `Set aside for ${nameOf(grant.member)} to invest` : `From ${nameOf(grant.sponsor)}, yours to invest`}
          </Text>
        </View>

        {!grant.closed && (
          <View style={styles.week}>
            <View style={styles.weekRow}>
              <Text style={styles.weekLabel}>This week</Text>
              <Text style={styles.weekValue}>{remaining !== null ? `${dollars(toInvestNow(grant))} left` : 'No weekly limit'}</Text>
            </View>
            <View style={styles.bar}>
              <View style={[styles.barFill, { width: `${Math.max(0, Math.min(1, share)) * 100}%` }]} />
            </View>
            <Text style={styles.weekNote}>
              {remaining !== null ? `${dollars(spent)} of ${dollars(weeklyCap)} spent · resets 7 days after the first buy of the week` : 'Buys are only limited by the balance and the per-buy cap'}
            </Text>
          </View>
        )}

        <Text style={styles.h2}>Rules</Text>
        <View style={styles.rules}>
          <Rule k="Weekly cap" v={hasWeeklyCap(grant) ? dollars(weeklyCap) : 'No limit'} />
          <Rule k="Per buy" v={hasPerBuyCap(grant) ? dollars(grant.perBuyCap) : 'No limit'} />
          <View style={styles.rule}>
            <Text style={styles.ruleKey}>Stocks</Text>
            {grant.allowAll ? (
              <Text style={styles.ruleVal}>Any stock</Text>
            ) : (
              <View style={styles.chips}>
                {grant.allowed.map((s) => (
                  <View key={s.address} style={styles.chip}>
                    <TickerBadge ticker={tickerOf({ ...s, decimals: 18 })} size={18} icon={s.icon} />
                    <Text style={styles.chipText}>{tickerOf({ ...s, decimals: 18 })}</Text>
                  </View>
                ))}
              </View>
            )}
          </View>
        </View>
        <Text style={styles.fine}>Outside these rules a buy waits for {sponsor ? 'you' : nameOf(grant.sponsor)} to approve it.</Text>

        {pending.length > 0 && (
          <>
            <Text style={styles.h2}>{sponsor ? 'Waiting for you' : 'Waiting for approval'}</Text>
            <View style={styles.list}>
              {pending.map((r) => (
                <View key={r.requestId} style={styles.item}>
                  <TickerBadge ticker={tickerOf(r.stock)} size={42} icon={r.stock.icon} />
                  <View style={styles.itemText}>
                    <Text style={styles.itemTitle}>
                      {dollars(r.amount)} of {tickerOf(r.stock)}
                    </Text>
                    <Text style={styles.itemNote}>
                      {sponsor ? `${nameOf(grant.member)} asked ${ago(r.createdAt)}` : `Asked ${ago(r.createdAt)}`}
                      {BigInt(r.amount) > balance ? ' · more than the balance' : ''}
                    </Text>
                  </View>
                  {sponsor ? (
                    <View style={styles.itemActions}>
                      <Small label="Decline" busy={acting === `decline:${r.requestId}`} disabled={!!acting} onPress={() => decline(r)} />
                      <Small label="Approve" primary busy={acting === `approve:${r.requestId}`} disabled={!!acting || BigInt(r.amount) > balance} onPress={() => approve(r)} />
                    </View>
                  ) : (
                    <Small label="Cancel" busy={acting === `cancel:${r.requestId}`} disabled={!!acting} onPress={() => cancel(r)} />
                  )}
                </View>
              ))}
            </View>
          </>
        )}

        <Text style={styles.h2}>Buys</Text>
        <View style={styles.list}>
          {grant.buys.map((b) => (
            <Pressable key={b.tx} accessibilityRole="link" onPress={() => WebBrowser.openBrowserAsync(`https://basescan.org/tx/${b.tx}`)} style={({ pressed }) => [styles.item, pressed && { opacity: 0.75 }]}>
              <TickerBadge ticker={tickerOf(b.stock)} size={42} icon={b.stock.icon} />
              <View style={styles.itemText}>
                <Text style={styles.itemTitle}>
                  {formatShares(b.stockOut, b.stock.decimals)} {tickerOf(b.stock)}
                </Text>
                <Text style={styles.itemNote}>
                  {ago(b.at)}
                  {b.requestId ? ' · approved' : ''}
                </Text>
              </View>
              <Text style={styles.itemAmount}>{dollars(b.usdcIn)}</Text>
            </Pressable>
          ))}
          {grant.buys.length === 0 && <Text style={styles.empty}>Nothing bought yet.</Text>}
        </View>

        {settled.length > 0 && (
          <>
            <Text style={styles.h2}>Past requests</Text>
            <View style={styles.list}>
              {settled.map((r) => (
                <View key={r.requestId} style={[styles.item, { opacity: 0.7 }]}>
                  <TickerBadge ticker={tickerOf(r.stock)} size={42} icon={r.stock.icon} />
                  <View style={styles.itemText}>
                    <Text style={styles.itemTitle}>
                      {dollars(r.amount)} of {tickerOf(r.stock)}
                    </Text>
                    <Text style={styles.itemNote}>{r.resolvedAt ? ago(r.resolvedAt) : ago(r.createdAt)}</Text>
                  </View>
                  <Text style={[styles.status, r.status === 'approved' && { color: colors.up }, r.status === 'declined' && { color: colors.down }]}>
                    {r.status === 'approved' ? 'Approved' : r.status === 'declined' ? 'Declined' : 'Cancelled'}
                  </Text>
                </View>
              ))}
            </View>
          </>
        )}

        <Text style={styles.fine}>Tokenized stocks track a price and give no ownership. Nothing here is advice.</Text>
      </ScrollView>

      {sponsor && !grant.closed && (
        <View style={[styles.actionBar, { paddingBottom: insets.bottom + 12 }]}>
          <Pressable accessibilityRole="button" disabled={!!acting} onPress={() => setSheet('withdraw')} style={({ pressed }) => [styles.ghost, pressed && { opacity: 0.7 }]}>
            <Text style={styles.ghostText}>Withdraw</Text>
          </Pressable>
          <Pressable accessibilityRole="button" disabled={!!acting} onPress={close} style={({ pressed }) => [styles.ghost, pressed && { opacity: 0.7 }]}>
            <Text style={[styles.ghostText, { color: '#FF7B7D' }]}>Close</Text>
          </Pressable>
          <PrimaryButton label="Top up" layout="center" compact loading={acting === 'topUp'} disabled={!!acting} onPress={() => setSheet('topUp')} style={{ flex: 1, alignSelf: 'stretch' }} />
        </View>
      )}

      <AmountSheet
        visible={sheet !== null}
        title={sheet === 'withdraw' ? 'Withdraw' : 'Top up'}
        note={
          sheet === 'withdraw'
            ? `${dollars(balance)} is in this grant. What you take back goes to your wallet.`
            : walletUsdc !== null
              ? `${dollars(walletUsdc)} USDC in your wallet on Base.`
              : 'Checking your USDC on Base…'
        }
        max={sheet === 'withdraw' ? balance : walletUsdc}
        cta={sheet === 'withdraw' ? 'Withdraw' : 'Add'}
        onClose={() => setSheet(null)}
        onSubmit={(amount) => {
          const which = sheet;
          setSheet(null);
          if (which === 'withdraw') withdraw(amount);
          else topUp(amount);
        }}
      />
    </View>
  );
}

function Rule({ k, v }: { k: string; v: string }) {
  return (
    <View style={styles.rule}>
      <Text style={styles.ruleKey}>{k}</Text>
      <Text style={styles.ruleVal}>{v}</Text>
    </View>
  );
}

function Small({ label, onPress, primary, busy, disabled }: { label: string; onPress: () => void; primary?: boolean; busy?: boolean; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        onPress();
      }}
      style={({ pressed }) => [styles.small, primary && styles.smallPrimary, (pressed || (disabled && !busy)) && { opacity: 0.6 }]}
    >
      <Text style={[styles.smallText, primary && { color: colors.ink }]}>{busy ? '…' : label}</Text>
    </Pressable>
  );
}

/** Type a USDC amount for a top up or a withdrawal. */
function AmountSheet({
  visible,
  title,
  note,
  max,
  cta,
  onClose,
  onSubmit,
}: {
  visible: boolean;
  title: string;
  note: string;
  max: bigint | null;
  cta: string;
  onClose: () => void;
  onSubmit: (amount: bigint) => void;
}) {
  const insets = useSafeAreaInsets();
  const [text, setText] = useState('');
  const amount = toUnits(text, USDC_DECIMALS);
  const over = max !== null && amount > max;
  const ok = amount > 0n && !over;
  const close = () => {
    setText('');
    onClose();
  };
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close}>
      <Pressable accessibilityLabel="Close" style={styles.scrim} onPress={close} />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}>
        <View style={styles.grab} />
        <Text style={styles.sheetTitle}>{title}</Text>
        <View style={styles.field}>
          <Text style={styles.unit}>$</Text>
          <TextInput
            autoFocus
            value={text}
            onChangeText={(t) => {
              const clean = t.replace(/[^0-9.]/g, '');
              const [whole = '', frac] = clean.split('.');
              setText(frac === undefined ? whole.slice(0, 7) : `${whole.slice(0, 7)}.${frac.slice(0, 2)}`);
            }}
            keyboardType="decimal-pad"
            placeholder="0"
            placeholderTextColor={colors.dim}
            style={styles.input}
          />
          <Text style={styles.unit}>USDC</Text>
        </View>
        <Text style={[styles.sheetNote, over && { color: colors.down }]}>{over ? `That is more than ${dollars(max!)}.` : note}</Text>
        <PrimaryButton
          label={ok ? `${cta} ${dollars(amount)}` : cta}
          layout="center"
          disabled={!ok}
          onPress={() => {
            const a = amount;
            setText('');
            onSubmit(a);
          }}
        />
      </View>
    </Modal>
  );
}

const GLASS = 'rgba(255,255,255,0.055)';
const EDGE = 'rgba(255,255,255,0.08)';

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  center: { marginTop: 80, textAlign: 'center', fontFamily: fonts.medium, fontSize: 15, color: colors.mute },
  retry: { marginTop: 14, textAlign: 'center', fontFamily: fonts.bold, fontSize: 15, color: colors.goldSoft },

  hero: { alignItems: 'center', marginTop: 10, paddingHorizontal: 24, gap: 6 },
  who: { alignItems: 'center', gap: 10, marginBottom: 10 },
  whoName: { fontFamily: fonts.bold, fontSize: 17, letterSpacing: tracking(-1, 17), color: colors.fg },
  balance: { fontFamily: fonts.extrabold, fontSize: 44, lineHeight: 50, letterSpacing: tracking(-3, 44), color: '#FFFFFF', fontVariant: ['tabular-nums'] },
  balanceNote: { textAlign: 'center', fontFamily: fonts.medium, fontSize: 14, color: colors.mute },

  week: { marginHorizontal: 20, marginTop: 24, padding: 16, borderRadius: 22, backgroundColor: GLASS, borderWidth: StyleSheet.hairlineWidth, borderColor: EDGE, gap: 10 },
  weekRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  weekLabel: { fontFamily: fonts.semibold, fontSize: 14, color: colors.mute },
  weekValue: { fontFamily: fonts.bold, fontSize: 15, color: colors.fg, fontVariant: ['tabular-nums'] },
  bar: { height: 3, borderRadius: 1.5, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.1)' },
  barFill: { height: 3, borderRadius: 1.5, backgroundColor: colors.goldSoft },
  weekNote: { fontFamily: fonts.medium, fontSize: 12.5, lineHeight: 17, color: colors.mute },

  h2: { marginHorizontal: 20, marginTop: 28, marginBottom: 10, fontFamily: fonts.extrabold, fontSize: 20, letterSpacing: tracking(-2.5, 20), color: colors.fg },
  rules: { marginHorizontal: 20, paddingHorizontal: 16, borderRadius: 22, backgroundColor: GLASS, borderWidth: StyleSheet.hairlineWidth, borderColor: EDGE },
  rule: { minHeight: 46, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.07)' },
  ruleKey: { fontFamily: fonts.medium, fontSize: 13.5, color: colors.mute },
  ruleVal: { fontFamily: fonts.semibold, fontSize: 13.5, color: colors.fg, fontVariant: ['tabular-nums'] },
  chips: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 6 },
  chip: { height: 28, paddingLeft: 5, paddingRight: 10, borderRadius: 14, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.08)' },
  chipText: { fontFamily: fonts.bold, fontSize: 12.5, color: colors.fg },
  fine: { marginHorizontal: 20, marginTop: 10, fontFamily: fonts.medium, fontSize: 12, lineHeight: 17, color: colors.dim },

  list: { marginHorizontal: 20, gap: 8 },
  item: { padding: 12, flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 20, backgroundColor: colors.card, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.07)' },
  itemText: { flex: 1, gap: 2 },
  itemTitle: { fontFamily: fonts.bold, fontSize: 15, letterSpacing: tracking(-0.5, 15), color: colors.fg },
  itemNote: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.mute },
  itemAmount: { fontFamily: fonts.bold, fontSize: 15, color: colors.fg, fontVariant: ['tabular-nums'] },
  itemActions: { flexDirection: 'row', gap: 6 },
  status: { fontFamily: fonts.bold, fontSize: 12.5, color: colors.mute },
  empty: { fontFamily: fonts.medium, fontSize: 14, color: colors.mute },

  small: { height: 34, paddingHorizontal: 12, borderRadius: 17, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  smallPrimary: { backgroundColor: colors.pill },
  smallText: { fontFamily: fonts.bold, fontSize: 13, color: colors.fg },

  actionBar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 20, paddingTop: 14, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(12,11,10,0.94)', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.08)' },
  ghost: { height: 50, paddingHorizontal: 18, borderRadius: 25, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.07)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.1)' },
  ghostText: { fontFamily: fonts.bold, fontSize: 15, color: colors.fg },

  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: { paddingHorizontal: 20, paddingTop: 8, backgroundColor: '#161514', borderTopLeftRadius: 32, borderTopRightRadius: 32, gap: 12 },
  grab: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.18)' },
  sheetTitle: { marginTop: 14, fontFamily: fonts.extrabold, fontSize: 22, letterSpacing: tracking(-2, 22), color: colors.fg },
  field: { height: 56, paddingHorizontal: 4, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.22)' },
  input: { flex: 1, fontFamily: fonts.extrabold, fontSize: 28, color: colors.fg, paddingVertical: 0 },
  unit: { fontFamily: fonts.bold, fontSize: 16, color: colors.mute },
  sheetNote: { fontFamily: fonts.medium, fontSize: 13, color: colors.mute, marginBottom: 4 },
});
