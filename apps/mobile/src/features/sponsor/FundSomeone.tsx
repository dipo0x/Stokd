import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { PrimaryButton } from '@/components/PrimaryButton';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Person } from '@/features/avatars/Person';
import { dollars } from '@/features/home/numbers';
import { tickerOfStock } from '@/features/home/StockCards';
import { TickerBadge } from '@/features/home/TickerBadge';
import { useSquadWallet } from '@/features/squads/useSquadWallet';
import { toUnits, USDC_DECIMALS } from '@/features/stocks/trade/units';
import { searchUsers, type PublicUser, type Stock } from '@/lib/api';
import { grantIdFromTx, openCalls } from '@/lib/allowanceChain';
import { useQuery } from '@/lib/cache';
import { queries } from '@/lib/queries';
import { unlockWithBiometrics } from '@/lib/unlock';
import { isUserCancel, sendBaseCalls } from '@/lib/wallet';
import { colors, fonts, tracking } from '@/theme';

import { nameOf } from './allowance';

/** Only digits and up to two decimals, like the squad price field. */
function cleanMoney(t: string) {
  const clean = t.replace(/[^0-9.]/g, '');
  const [whole = '', frac] = clean.split('.');
  return frac === undefined ? whole.slice(0, 7) : `${whole.slice(0, 7)}.${frac.slice(0, 2)}`;
}

/**
 * Fund someone: pick a person, put USDC aside for them and set the rules they can buy within. Inside
 * the rules they buy on their own; outside them, you approve each buy. Your wallet confirms at the end.
 */
export function FundSomeone() {
  const insets = useSafeAreaInsets();
  const me = useQuery(queries.me()).data ?? null;
  const stocks = useQuery(queries.stocks()).data ?? null;
  const suggested = useQuery(queries.recommended()).data ?? null;
  const { cfg, address, balance, refresh: refreshWallet } = useSquadWallet();

  const [person, setPerson] = useState<PublicUser | null>(null);
  const [who, setWho] = useState('');
  // Search results keyed by the query they answer, so a stale answer is never shown for new text.
  const [found, setFound] = useState<{ q: string; users: PublicUser[] } | null>(null);
  const [depositText, setDepositText] = useState('');
  const [weeklyText, setWeeklyText] = useState('');
  const [perBuyText, setPerBuyText] = useState('');
  const [anyStock, setAnyStock] = useState(true);
  const [picked, setPicked] = useState<string[]>([]);
  const [stockSearch, setStockSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [opened, setOpened] = useState<{ grantId: string | null } | null>(null);

  const q = who.trim().replace(/^@/, '');
  useEffect(() => {
    if (!q) return;
    const ctl = new AbortController();
    const t = setTimeout(() => {
      searchUsers(q, ctl.signal)
        .then((users) => setFound({ q, users }))
        .catch(() => {});
    }, 180);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [q]);

  const people = found?.q === q ? found.users : null;
  const notMe = (u: PublicUser) => !me || u.address.toLowerCase() !== me.address.toLowerCase();
  const candidates = (q ? people ?? [] : suggested ?? []).filter(notMe).slice(0, 8);

  const deposit = toUnits(depositText, USDC_DECIMALS);
  const weeklyCap = toUnits(weeklyText, USDC_DECIMALS);
  const perBuyCap = toUnits(perBuyText, USDC_DECIMALS);
  const short = balance !== null && deposit > balance;
  const capsOk = (weeklyCap === 0n || perBuyCap === 0n || perBuyCap <= weeklyCap);
  const stocksOk = anyStock || picked.length > 0;
  const ready = !!person && deposit > 0n && !short && capsOk && stocksOk;

  const sq = stockSearch.trim().toLowerCase();
  const stockList = useMemo(() => {
    if (!stocks) return [];
    const list = sq ? stocks.filter((s) => s.symbol.toLowerCase().includes(sq) || s.name.toLowerCase().includes(sq)) : stocks;
    // Picked stocks stay at the top so the list reads as "yours, then the rest".
    return [...list].sort((a, b) => Number(picked.includes(b.address)) - Number(picked.includes(a.address))).slice(0, sq ? 8 : 12);
  }, [stocks, sq, picked]);
  const pickedStocks = (stocks ?? []).filter((s) => picked.includes(s.address));

  const togglePick = (s: Stock) => {
    Haptics.selectionAsync();
    setPicked((p) => (p.includes(s.address) ? p.filter((a) => a !== s.address) : [...p, s.address]));
  };

  const fund = async () => {
    if (!person || !ready || busy) return;
    if (!(await unlockWithBiometrics())) return;
    setBusy(true);
    try {
      const c = cfg;
      if (!c?.allowance) {
        Alert.alert('Not switched on yet', 'The Allowance contract has no address on the server yet. Nothing was sent.');
        return;
      }
      const calls = await openCalls(c, address!, {
        member: person.address,
        deposit,
        weeklyCap,
        perBuyCap,
        allowed: anyStock ? [] : picked,
      });
      const hash = await sendBaseCalls(calls, c.squadChainId);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      const grantId = await grantIdFromTx(c, hash).catch(() => null);
      setOpened({ grantId });
      refreshWallet();
    } catch (err) {
      if (!isUserCancel(err)) Alert.alert('That didn’t go through', err instanceof Error ? err.message : 'Nothing was spent beyond network fees.');
    } finally {
      setBusy(false);
    }
  };

  if (opened && person) {
    return (
      <View style={styles.root}>
        <ScreenHeader title="Funded" close onBack={() => router.back()} />
        <View style={styles.done}>
          <View style={styles.doneDisc}>
            <Icon name="check" size={34} color={colors.ink} strokeWidth={2.6} />
          </View>
          <Text style={styles.doneTitle}>You fund {nameOf(person)}</Text>
          <Text style={styles.doneNote}>
            {dollars(deposit)} is set aside on Base for them to invest. Inside your rules they buy on their own; outside them you approve each buy.
          </Text>
        </View>
        <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
          {opened.grantId ? (
            <PrimaryButton
              label="View the grant"
              layout="center"
              onPress={() => router.replace({ pathname: '/sponsor/[grantId]', params: { grantId: opened.grantId! } })}
            />
          ) : (
            <>
              <Text style={styles.hint}>It shows up on your home screen in a moment.</Text>
              <PrimaryButton label="Done" layout="center" onPress={() => router.back()} />
            </>
          )}
        </View>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <ScreenHeader title="Fund someone" />
      <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24 }}>
        <Label>WHO</Label>
        {person ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              Haptics.selectionAsync();
              setPerson(null);
            }}
            style={styles.chosen}
          >
            <Person avatar={person.avatar} size={46} />
            <View style={{ flex: 1 }}>
              <Text style={styles.chosenName}>{nameOf(person)}</Text>
              <Text style={styles.muted}>They invest what you put aside, within your rules</Text>
            </View>
            <Text style={styles.change}>Change</Text>
          </Pressable>
        ) : (
          <>
            <View style={styles.field}>
              <Icon name="at" size={18} color={colors.mute} />
              <TextInput
                value={who}
                onChangeText={setWho}
                placeholder="Search a handle"
                placeholderTextColor={colors.dim}
                autoCapitalize="none"
                autoCorrect={false}
                style={styles.input}
              />
            </View>
            <View style={styles.results}>
              {candidates.map((u) => (
                <Pressable
                  key={u.address}
                  accessibilityRole="button"
                  onPress={() => {
                    Haptics.selectionAsync();
                    setPerson(u);
                    setWho('');
                  }}
                  style={({ pressed }) => [styles.personRow, pressed && { opacity: 0.7 }]}
                >
                  <Person avatar={u.avatar} size={40} />
                  <Text style={styles.personName}>{nameOf(u)}</Text>
                  <Icon name="chevronRight" size={18} color={colors.dim} />
                </Pressable>
              ))}
              {q && people === null && <Text style={styles.muted}>Searching…</Text>}
              {q && people !== null && candidates.length === 0 && <Text style={styles.muted}>No one named @{q}.</Text>}
              {!q && suggested === null && <Text style={styles.muted}>Loading…</Text>}
            </View>
          </>
        )}

        <Label>DEPOSIT</Label>
        <View style={styles.field}>
          <Text style={styles.unit}>$</Text>
          <TextInput value={depositText} onChangeText={(t) => setDepositText(cleanMoney(t))} keyboardType="decimal-pad" placeholder="0" placeholderTextColor={colors.dim} style={[styles.input, styles.big]} />
          <Text style={styles.unit}>USDC</Text>
        </View>
        <Text style={short ? styles.warn : styles.sum}>
          {balance === null ? 'Checking your USDC on Base…' : short ? `You have ${dollars(balance)} on Base.` : `${dollars(balance)} in your wallet. You can take back what isn’t spent.`}
        </Text>

        <Label>WEEKLY CAP</Label>
        <View style={styles.field}>
          <Text style={styles.unit}>$</Text>
          <TextInput value={weeklyText} onChangeText={(t) => setWeeklyText(cleanMoney(t))} keyboardType="decimal-pad" placeholder="No limit" placeholderTextColor={colors.dim} style={[styles.input, styles.big]} />
          <Text style={styles.unit}>a week</Text>
        </View>
        <Text style={styles.sum}>The most they can spend in any 7 days without asking you.</Text>

        <Label>PER BUY</Label>
        <View style={styles.field}>
          <Text style={styles.unit}>$</Text>
          <TextInput value={perBuyText} onChangeText={(t) => setPerBuyText(cleanMoney(t))} keyboardType="decimal-pad" placeholder="No limit" placeholderTextColor={colors.dim} style={[styles.input, styles.big]} />
          <Text style={styles.unit}>a buy</Text>
        </View>
        <Text style={capsOk ? styles.sum : styles.warn}>{capsOk ? 'The most one buy can be without asking you.' : 'The per-buy cap can’t be more than the weekly cap.'}</Text>

        <Label>STOCKS</Label>
        <View style={styles.card}>
          <View style={styles.toggle}>
            <View style={{ flex: 1 }}>
              <Text style={styles.toggleTitle}>Any stock</Text>
              <Text style={styles.toggleSub}>{anyStock ? 'Every tokenized stock on Base' : `${picked.length} ${picked.length === 1 ? 'stock' : 'stocks'} allowed`}</Text>
            </View>
            <Switch
              value={anyStock}
              onValueChange={(v) => {
                Haptics.selectionAsync();
                setAnyStock(v);
              }}
              trackColor={{ true: colors.goldSoft, false: 'rgba(255,255,255,0.14)' }}
            />
          </View>
        </View>
        {!anyStock && (
          <>
            <View style={styles.field}>
              <Icon name="search" size={18} color={colors.mute} />
              <TextInput
                value={stockSearch}
                onChangeText={setStockSearch}
                placeholder="Search a stock"
                placeholderTextColor={colors.dim}
                autoCapitalize="characters"
                autoCorrect={false}
                style={styles.input}
              />
            </View>
            <View style={styles.results}>
              {stockList.map((s) => {
                const on = picked.includes(s.address);
                return (
                  <Pressable key={s.address} accessibilityRole="checkbox" accessibilityState={{ checked: on }} onPress={() => togglePick(s)} style={({ pressed }) => [styles.stockRow, pressed && { opacity: 0.7 }]}>
                    <TickerBadge ticker={tickerOfStock(s)} size={40} icon={s.icon} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.personName}>{tickerOfStock(s)}</Text>
                      <Text style={styles.muted} numberOfLines={1}>
                        {s.name}
                      </Text>
                    </View>
                    <View style={[styles.checkbox, on && styles.checkboxOn]}>{on && <Icon name="check" size={13} color={colors.ink} strokeWidth={3} />}</View>
                  </Pressable>
                );
              })}
              {stocks === null && <Text style={styles.muted}>Loading…</Text>}
              {stocks && stockList.length === 0 && <Text style={styles.muted}>No stock matches “{stockSearch}”.</Text>}
            </View>
          </>
        )}

        {person && deposit > 0n && (
          <>
            <Label>REVIEW</Label>
            <View style={styles.review}>
              <Row k="You fund" v={nameOf(person)} />
              <Row k="Deposit" v={dollars(deposit)} />
              <Row k="Weekly cap" v={weeklyCap > 0n ? dollars(weeklyCap) : 'No limit'} />
              <Row k="Per buy" v={perBuyCap > 0n ? dollars(perBuyCap) : 'No limit'} />
              <Row k="Stocks" v={anyStock ? 'Any stock' : pickedStocks.map(tickerOfStock).join(', ') || '—'} last />
            </View>
            <Text style={styles.fine}>Stock goes to {nameOf(person)}; only you can take USDC back. Tokenized stocks track a price and give no ownership. Nothing here is advice.</Text>
          </>
        )}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
        {!ready && !busy && (
          <Text style={styles.hint}>
            {!person ? 'Pick a person to continue' : deposit === 0n ? 'Enter a deposit' : short ? 'Not enough USDC on Base' : !capsOk ? 'Lower the per-buy cap' : 'Pick at least one stock, or allow any'}
          </Text>
        )}
        <PrimaryButton
          label={busy ? 'Confirming…' : person ? `Fund ${nameOf(person)}` : 'Fund someone'}
          trailing={<Icon name="arrowRight" size={20} color={colors.ink} strokeWidth={2} />}
          disabled={!ready || busy}
          loading={busy}
          onPress={fund}
        />
      </View>
    </View>
  );
}

const Label = ({ children }: { children: string }) => <Text style={styles.label}>{children}</Text>;

function Row({ k, v, last }: { k: string; v: string; last?: boolean }) {
  return (
    <View style={[styles.reviewRow, !last && styles.rule]}>
      <Text style={styles.reviewKey}>{k}</Text>
      <Text style={styles.reviewVal} numberOfLines={2}>
        {v}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  label: { marginTop: 20, marginBottom: 10, fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: colors.mute },
  field: { height: 52, paddingHorizontal: 4, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.22)' },
  input: { flex: 1, fontFamily: fonts.semibold, fontSize: 16, color: colors.fg, paddingVertical: 0 },
  big: { fontFamily: fonts.extrabold, fontSize: 26 },
  unit: { fontFamily: fonts.bold, fontSize: 16, color: colors.mute },
  results: { marginTop: 4 },
  personRow: { height: 56, flexDirection: 'row', alignItems: 'center', gap: 12 },
  personName: { flex: 1, fontFamily: fonts.bold, fontSize: 15, color: colors.fg },
  stockRow: { height: 56, flexDirection: 'row', alignItems: 'center', gap: 12 },
  checkbox: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.22)' },
  checkboxOn: { backgroundColor: colors.goldSoft, borderColor: colors.goldSoft },
  chosen: { height: 68, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 18, backgroundColor: colors.card },
  chosenName: { fontFamily: fonts.bold, fontSize: 15, color: colors.fg },
  change: { fontFamily: fonts.bold, fontSize: 14, color: colors.goldSoft },
  muted: { fontFamily: fonts.medium, fontSize: 13.5, color: colors.mute },
  warn: { marginTop: 8, fontFamily: fonts.medium, fontSize: 13, color: colors.down },
  sum: { marginTop: 8, fontFamily: fonts.medium, fontSize: 13, color: colors.mute },
  card: { paddingHorizontal: 18, borderRadius: 24, backgroundColor: colors.card },
  toggle: { paddingVertical: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  toggleTitle: { fontFamily: fonts.bold, fontSize: 16, color: colors.fg },
  toggleSub: { marginTop: 2, fontFamily: fonts.medium, fontSize: 13, color: colors.mute },
  review: { paddingHorizontal: 16, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.055)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.07)' },
  reviewRow: { minHeight: 44, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  rule: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.08)' },
  reviewKey: { fontFamily: fonts.medium, fontSize: 13.5, color: colors.mute },
  reviewVal: { flexShrink: 1, textAlign: 'right', fontFamily: fonts.semibold, fontSize: 13.5, color: colors.fg, fontVariant: ['tabular-nums'] },
  fine: { marginTop: 12, fontFamily: fonts.medium, fontSize: 12, lineHeight: 17, color: colors.dim },
  hint: { marginBottom: 10, textAlign: 'center', fontFamily: fonts.medium, fontSize: 13, color: colors.mute },
  footer: { paddingHorizontal: 20, paddingTop: 10 },

  done: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28, gap: 12 },
  doneDisc: { width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.goldSoft },
  doneTitle: { marginTop: 8, textAlign: 'center', fontFamily: fonts.extrabold, fontSize: 26, letterSpacing: tracking(-2.5, 26), color: colors.fg },
  doneNote: { textAlign: 'center', fontFamily: fonts.medium, fontSize: 15, lineHeight: 15 * 1.4, color: colors.mute },
});
