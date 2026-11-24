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
import { contractBuyable, isMint, searchUsers, type PublicUser, type Stock } from '@/lib/api';
import { grantIdFromTx, openCalls } from '@/lib/allowanceChain';
import { useQuery } from '@/lib/cache';
import { ensureCanTrade } from '@/lib/eligibility';
import { t as tr, useT } from '@/lib/i18n';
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
  const t = useT();
  const insets = useSafeAreaInsets();
  const me = useQuery(queries.me()).data ?? null;
  // An allowance buys on Base, so only Base tokens can be picked (not stocks listed by Solana mint).
  const allStocks = useQuery(queries.stocks()).data;
  const stocks = useMemo(() => allStocks?.filter((s) => !isMint(s.address) && contractBuyable(s)) ?? null, [allStocks]);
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
    const timer = setTimeout(() => {
      searchUsers(q, ctl.signal)
        .then((users) => setFound({ q, users }))
        .catch(() => {});
    }, 180);
    return () => {
      clearTimeout(timer);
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
    if (!(await ensureCanTrade('base'))) return;
    if (!(await unlockWithBiometrics())) return;
    setBusy(true);
    try {
      const c = cfg;
      if (!c?.allowance) {
        Alert.alert(tr('sponsor.fund.offTitle'), tr('sponsor.fund.offBody'));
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
      if (!isUserCancel(err)) Alert.alert(tr('sponsor.failTitle'), err instanceof Error ? err.message : tr('sponsor.failBody'));
    } finally {
      setBusy(false);
    }
  };

  if (opened && person) {
    return (
      <View style={styles.root}>
        <ScreenHeader title={t('sponsor.fund.doneHeader')} close onBack={() => router.back()} />
        <View style={styles.done}>
          <View style={styles.doneDisc}>
            <Icon name="check" size={34} color={colors.ink} strokeWidth={2.6} />
          </View>
          <Text style={styles.doneTitle}>{t('sponsor.fund.doneTitle', { name: nameOf(person) })}</Text>
          <Text style={styles.doneNote}>{t('sponsor.fund.doneNote', { amount: dollars(deposit) })}</Text>
        </View>
        <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
          {opened.grantId ? (
            <PrimaryButton
              label={t('sponsor.fund.viewGrant')}
              layout="center"
              onPress={() => router.replace({ pathname: '/sponsor/[grantId]', params: { grantId: opened.grantId! } })}
            />
          ) : (
            <>
              <Text style={styles.hint}>{t('sponsor.fund.showsSoon')}</Text>
              <PrimaryButton label={t('sponsor.done')} layout="center" onPress={() => router.back()} />
            </>
          )}
        </View>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <ScreenHeader title={t('sponsor.fund.title')} />
      <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24 }}>
        <Label>{t('sponsor.fund.label.who')}</Label>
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
              <Text style={styles.muted}>{t('sponsor.fund.chosenNote')}</Text>
            </View>
            <Text style={styles.change}>{t('sponsor.fund.change')}</Text>
          </Pressable>
        ) : (
          <>
            <View style={styles.field}>
              <Icon name="at" size={18} color={colors.mute} />
              <TextInput
                value={who}
                onChangeText={setWho}
                placeholder={t('sponsor.fund.searchHandle')}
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
              {q && people === null && <Text style={styles.muted}>{t('sponsor.searching')}</Text>}
              {q && people !== null && candidates.length === 0 && <Text style={styles.muted}>{t('sponsor.fund.noOne', { q })}</Text>}
              {!q && suggested === null && <Text style={styles.muted}>{t('sponsor.loading')}</Text>}
            </View>
          </>
        )}

        <Label>{t('sponsor.fund.label.deposit')}</Label>
        <View style={styles.field}>
          <Text style={styles.unit}>$</Text>
          <TextInput value={depositText} onChangeText={(v) => setDepositText(cleanMoney(v))} keyboardType="decimal-pad" placeholder="0" placeholderTextColor={colors.dim} style={[styles.input, styles.big]} />
          <Text style={styles.unit}>USDC</Text>
        </View>
        <Text style={short ? styles.warn : styles.sum}>
          {balance === null
            ? t('sponsor.fund.checking')
            : short
              ? t('sponsor.fund.youHave', { amount: dollars(balance) })
              : t('sponsor.fund.inWallet', { amount: dollars(balance) })}
        </Text>

        <Label>{t('sponsor.fund.label.weekly')}</Label>
        <View style={styles.field}>
          <Text style={styles.unit}>$</Text>
          <TextInput value={weeklyText} onChangeText={(v) => setWeeklyText(cleanMoney(v))} keyboardType="decimal-pad" placeholder={t('sponsor.noLimit')} placeholderTextColor={colors.dim} style={[styles.input, styles.big]} />
          <Text style={styles.unit}>{t('sponsor.fund.aWeek')}</Text>
        </View>
        <Text style={styles.sum}>{t('sponsor.fund.weeklyNote')}</Text>

        <Label>{t('sponsor.fund.label.perBuy')}</Label>
        <View style={styles.field}>
          <Text style={styles.unit}>$</Text>
          <TextInput value={perBuyText} onChangeText={(v) => setPerBuyText(cleanMoney(v))} keyboardType="decimal-pad" placeholder={t('sponsor.noLimit')} placeholderTextColor={colors.dim} style={[styles.input, styles.big]} />
          <Text style={styles.unit}>{t('sponsor.fund.aBuy')}</Text>
        </View>
        <Text style={capsOk ? styles.sum : styles.warn}>{capsOk ? t('sponsor.fund.perBuyNote') : t('sponsor.fund.capsBad')}</Text>

        <Label>{t('sponsor.fund.label.stocks')}</Label>
        <View style={styles.card}>
          <View style={styles.toggle}>
            <View style={{ flex: 1 }}>
              <Text style={styles.toggleTitle}>{t('sponsor.anyStock')}</Text>
              <Text style={styles.toggleSub}>{anyStock
                  ? t('sponsor.fund.everyStock')
                  : t(picked.length === 1 ? 'sponsor.fund.allowed.one' : 'sponsor.fund.allowed.other', { n: picked.length })}</Text>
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
                placeholder={t('sponsor.fund.searchStock')}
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
              {stocks === null && <Text style={styles.muted}>{t('sponsor.loading')}</Text>}
              {stocks && stockList.length === 0 && <Text style={styles.muted}>{t('sponsor.fund.noStock', { query: stockSearch })}</Text>}
            </View>
          </>
        )}

        {person && deposit > 0n && (
          <>
            <Label>{t('sponsor.fund.label.review')}</Label>
            <View style={styles.review}>
              <Row k={t('sponsor.fund.review.youFund')} v={nameOf(person)} />
              <Row k={t('sponsor.fund.review.deposit')} v={dollars(deposit)} />
              <Row k={t('sponsor.weeklyCap')} v={weeklyCap > 0n ? dollars(weeklyCap) : t('sponsor.noLimit')} />
              <Row k={t('sponsor.perBuy')} v={perBuyCap > 0n ? dollars(perBuyCap) : t('sponsor.noLimit')} />
              <Row k={t('sponsor.stocks')} v={anyStock ? t('sponsor.anyStock') : pickedStocks.map(tickerOfStock).join(', ') || '—'} last />
            </View>
            <Text style={styles.fine}>{t('sponsor.fund.fine', { name: nameOf(person) })}</Text>
          </>
        )}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
        {!ready && !busy && (
          <Text style={styles.hint}>
            {!person
              ? t('sponsor.fund.hint.person')
              : deposit === 0n
                ? t('sponsor.fund.hint.deposit')
                : short
                  ? t('sponsor.fund.hint.short')
                  : !capsOk
                    ? t('sponsor.fund.hint.caps')
                    : t('sponsor.fund.hint.stocks')}
          </Text>
        )}
        <PrimaryButton
          label={busy ? t('sponsor.confirming') : person ? t('sponsor.fund.fundName', { name: nameOf(person) }) : t('sponsor.fund.title')}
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
