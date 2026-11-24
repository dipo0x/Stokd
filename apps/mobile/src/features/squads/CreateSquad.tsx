import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { encodeFunctionData, parseAbi, parseUnits, zeroAddress } from 'viem';
import { Alert, ScrollView, StyleSheet, Switch, Text, TextInput, View, Pressable } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { PrimaryButton } from '@/components/PrimaryButton';
import { ScreenHeader } from '@/components/ScreenHeader';
import { TickerBadge } from '@/features/home/TickerBadge';
import { StockRow } from '@/features/home/StockCards';
import { contractBuyable, fetchConfig, isMint } from '@/lib/api';
import { useQuery } from '@/lib/cache';
import { ensureCanTrade } from '@/lib/eligibility';
import { intlTag, t as tr, useT, type Key } from '@/lib/i18n';
import { isUserCancel, sendBaseCalls } from '@/lib/wallet';
import { syncPush } from '@/lib/push';
import { queries } from '@/lib/queries';
import { colors, fonts, tracking } from '@/theme';
import { useNow } from '@/lib/useNow';

const MIN_SEATS = 2;
const MAX_SEATS = 50;
const MIN_PRICE = 1;
const MAX_DAYS_AHEAD = 730;
const MONTHS: Key[] = [
  'squads.create.month.jan',
  'squads.create.month.feb',
  'squads.create.month.mar',
  'squads.create.month.apr',
  'squads.create.month.may',
  'squads.create.month.jun',
  'squads.create.month.jul',
  'squads.create.month.aug',
  'squads.create.month.sep',
  'squads.create.month.oct',
  'squads.create.month.nov',
  'squads.create.month.dec',
];
/** One-letter weekday headers, Sunday first. */
const WEEKDAYS: Key[] = [
  'squads.create.weekday.sun',
  'squads.create.weekday.mon',
  'squads.create.weekday.tue',
  'squads.create.weekday.wed',
  'squads.create.weekday.thu',
  'squads.create.weekday.fri',
  'squads.create.weekday.sat',
];

const pad = (n: number) => String(n).padStart(2, '0');

/** Start a squad: search for the stock, then type the seats and price per seat and pick when it closes. */
export function CreateSquad() {
  const t = useT();
  const now = useNow(15_000);
  const insets = useSafeAreaInsets();
  // Squads buy a Base token: stocks bought on Solana (listed by mint) can't be a squad's stock.
  const allStocks = useQuery(queries.stocks()).data;
  const stocks = useMemo(() => allStocks?.filter((s) => !isMint(s.address) && contractBuyable(s)) ?? null, [allStocks]);
  const params = useLocalSearchParams<{ stock?: string }>();
  const [stock, setStock] = useState<string | null>(params.stock ?? null);
  const [changing, setChanging] = useState(false);
  const [search, setSearch] = useState('');
  const [seatsText, setSeatsText] = useState('5');
  const [priceText, setPriceText] = useState('10');
  const [date, setDate] = useState(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + 1);
    return d;
  });
  const [hour, setHour] = useState(18);
  const [minute, setMinute] = useState(0);
  const [weekly, setWeekly] = useState(false);
  const [nearby, setNearby] = useState(true);
  const [guard, setGuard] = useState(true);

  const q = search.trim().toLowerCase();
  const matches = useMemo(() => {
    if (!stocks) return [];
    const list = q ? stocks.filter((s) => s.symbol.toLowerCase().includes(q) || (s.name ?? '').toLowerCase().includes(q)) : stocks;
    return list.slice(0, 20);
  }, [stocks, q]);

  const chosenStock = stocks?.find((s) => s.address === stock) ?? null;
  const seats = Number.parseInt(seatsText, 10);
  const price = Number.parseFloat(priceText);
  const closesAt = useMemo(() => {
    const d = new Date(date);
    d.setHours(hour, minute, 0, 0);
    return d;
  }, [date, hour, minute]);

  const seatsOk = Number.isInteger(seats) && seats >= MIN_SEATS && seats <= MAX_SEATS;
  const priceOk = Number.isFinite(price) && price >= MIN_PRICE && price <= 250;
  const timeOk = closesAt.getTime() > now + 5 * 60_000;
  const ready = !!chosenStock && seatsOk && priceOk && timeOk;
  const hoursOpen = Math.max(1, Math.round((closesAt.getTime() - now) / 3_600_000));

  const [busy, setBusy] = useState(false);
  const create = async () => {
    if (!chosenStock || busy) return;
    if (!(await ensureCanTrade('squads'))) return;
    setBusy(true);
    try {
      const cfg = await fetchConfig();
      if (!cfg.squad) {
        Alert.alert(tr('squads.create.offTitle'), tr('squads.create.offBody'));
        return;
      }
      // On the testnet the real stock tokens don't exist, so each stock maps to a test token.
      const stockToken = cfg.testnet ? cfg.testStocks?.[chosenStock.symbol] : chosenStock.address;
      if (!stockToken) {
        Alert.alert(tr('squads.create.noTestTitle'), tr('squads.create.noTestBody'));
        return;
      }
      const data = encodeFunctionData({
        abi: parseAbi(['function createSquad(address stock, uint8 seats, uint256 seatPrice, uint64 deadline, address gate) returns (uint256)']),
        functionName: 'createSquad',
        args: [stockToken as `0x${string}`, seats, parseUnits(String(price), 6), BigInt(Math.floor(closesAt.getTime() / 1000)), zeroAddress],
      });
      await sendBaseCalls([{ to: cfg.squad, data, value: '0' }], cfg.squadChainId);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      // A squad of your own: worth being told when it fills, so this is when the notification prompt shows.
      void syncPush({ ask: true });
      Alert.alert(tr('squads.create.createdTitle'), cfg.testnet ? tr('squads.create.createdTest') : tr('squads.create.createdBody'));
      router.replace('/squads');
    } catch (err) {
      if (!isUserCancel(err)) Alert.alert(tr('squads.create.failTitle'), err instanceof Error ? err.message : tr('squads.create.failBody'));
    } finally {
      setBusy(false);
    }
  };

  const step = (set: (n: number) => void, cur: number, by: number, mod: number) => {
    Haptics.selectionAsync();
    set((cur + by + mod) % mod);
  };

  return (
    <View style={styles.root}>
      <ScreenHeader title={t('squads.create.title')} />
      <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24 }}>
        <Label>{t('squads.create.label.stock')}</Label>
        {chosenStock && !changing ? (
          <Pressable onPress={() => { Haptics.selectionAsync(); setChanging(true); }} style={styles.chosen}>
            <TickerBadge ticker={chosenStock.symbol.replace(/c$/, '')} size={48} icon={chosenStock.icon} />
            <View style={{ flex: 1 }}>
              <Text style={styles.chipText}>{chosenStock.symbol}</Text>
              {chosenStock.name ? <Text style={styles.muted} numberOfLines={1}>{chosenStock.name}</Text> : null}
            </View>
            <Text style={styles.change}>{t('squads.create.change')}</Text>
          </Pressable>
        ) : (
          <>
            <View style={styles.field}>
              <Icon name="search" size={18} color={colors.mute} />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder={t('squads.create.searchStock')}
                placeholderTextColor={colors.dim}
                autoCapitalize="characters"
                autoCorrect={false}
                style={styles.input}
              />
            </View>
            <View style={styles.results}>
              {matches.slice(0, q ? 8 : 6).map((s) => (
                <StockRow key={s.address} stock={s} onPress={() => { Haptics.selectionAsync(); setStock(s.address); setSearch(''); setChanging(false); }} />
              ))}
              {stocks === null && <Text style={styles.muted}>{t('squads.loading')}</Text>}
              {stocks && matches.length === 0 && <Text style={styles.muted}>{t('squads.create.noStock', { query: search })}</Text>}
            </View>
          </>
        )}

        <Label>{t('squads.create.label.seats')}</Label>
        <View style={styles.field}>
          <TextInput value={seatsText} onChangeText={(v) => setSeatsText(v.replace(/\D/g, '').slice(0, 2))} keyboardType="number-pad" style={[styles.input, styles.big]} />
          <Text style={styles.unit}>{t('squads.create.people')}</Text>
        </View>
        {!seatsOk && seatsText !== '' && <Text style={styles.warn}>{t('squads.create.seatsRange', { min: MIN_SEATS, max: MAX_SEATS })}</Text>}

        <Label>{t('squads.create.label.price')}</Label>
        <View style={styles.field}>
          <Text style={styles.unit}>$</Text>
          <TextInput
            value={priceText}
            onChangeText={(v) => {
              const clean = v.replace(/[^0-9.]/g, '');
              const [whole = '', frac] = clean.split('.');
              setPriceText(frac === undefined ? whole.slice(0, 6) : `${whole.slice(0, 6)}.${frac.slice(0, 2)}`);
            }}
            keyboardType="decimal-pad"
            style={[styles.input, styles.big]}
          />
          <Text style={styles.unit}>USDC</Text>
        </View>
        {!priceOk && priceText !== '' && <Text style={styles.warn}>{t('squads.create.priceRange', { min: MIN_PRICE, max: 250 })}</Text>}
        {seatsOk && priceOk && <Text style={styles.sum}>{t('squads.create.total', { amount: (seats * price).toLocaleString('en-US', { maximumFractionDigits: 2 }) })}</Text>}

        <Label>{t('squads.create.label.closes')}</Label>
        <Calendar value={date} onChange={(d) => { Haptics.selectionAsync(); setDate(d); }} />
        <View style={styles.timeRow}>
          <Stepper value={pad(hour)} onUp={() => step(setHour, hour, 1, 24)} onDown={() => step(setHour, hour, -1, 24)} />
          <Text style={styles.colon}>:</Text>
          <Stepper value={pad(minute)} onUp={() => step(setMinute, minute, 5, 60)} onDown={() => step(setMinute, minute, -5, 60)} />
        </View>
        <Text style={timeOk ? styles.sum : styles.warn}>
          {timeOk
            ? t('squads.create.closesAt', {
                date: closesAt.toLocaleDateString(intlTag(), { weekday: 'short', month: 'short', day: 'numeric' }),
                time: closesAt.toLocaleTimeString(intlTag(), { hour: 'numeric', minute: '2-digit' }),
                hours: hoursOpen,
              })
            : t('squads.create.timeTooSoon')}
        </Text>

        <View style={styles.card}>
          <Toggle title={t('squads.create.weekly')} sub={t('squads.create.weeklySub')} value={weekly} onChange={setWeekly} />
          <Toggle title={t('squads.create.nearby')} sub={t('squads.create.nearbySub')} value={nearby} onChange={setNearby} />
          <Toggle title={t('squads.create.guard')} sub={t('squads.create.guardSub')} value={guard} onChange={setGuard} last />
        </View>
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
        {!ready && !busy && (
          <Text style={styles.hint}>
            {!chosenStock
              ? t('squads.create.hint.stock')
              : !seatsOk
                ? t('squads.create.hint.seats', { min: MIN_SEATS, max: MAX_SEATS })
                : !priceOk
                  ? t('squads.create.hint.price')
                  : t('squads.create.hint.time')}
          </Text>
        )}
        <PrimaryButton
          label={busy ? t('squads.create.creating') : t('squads.create.cta')}
          trailing={<Icon name="arrowRight" size={20} color={colors.ink} strokeWidth={2} />}
          disabled={!ready || busy}
          loading={busy}
          onPress={create}
        />
      </View>
    </View>
  );
}


/** A month grid with a tappable month and year to jump anywhere: today to two years ahead are pickable, earlier and later days are dimmed. */
function Calendar({ value, onChange }: { value: Date; onChange: (d: Date) => void }) {
  const t = useT();
  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);
  const last = useMemo(() => new Date(today.getTime() + MAX_DAYS_AHEAD * 86_400_000), [today]);
  const [view, setView] = useState(() => new Date(value.getFullYear(), value.getMonth(), 1));
  const [picking, setPicking] = useState(false);
  const years = Array.from({ length: last.getFullYear() - today.getFullYear() + 1 }, (_, i) => today.getFullYear() + i);
  const monthOk = (y: number, m: number) => new Date(y, m + 1, 0) >= today && new Date(y, m, 1) <= last;
  const first = view.getDay();
  const count = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();
  const cells = [...Array<null>(first).fill(null), ...Array.from({ length: count }, (_, i) => new Date(view.getFullYear(), view.getMonth(), i + 1))];
  const canBack = view > new Date(today.getFullYear(), today.getMonth(), 1);
  const canNext = new Date(view.getFullYear(), view.getMonth() + 1, 1) <= last;
  const move = (by: number) => {
    Haptics.selectionAsync();
    setView(new Date(view.getFullYear(), view.getMonth() + by, 1));
  };
  const same = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  return (
    <View style={styles.cal}>
      <View style={styles.calHead}>
        <Pressable hitSlop={12} disabled={!canBack} onPress={() => move(-1)} style={{ opacity: canBack ? 1 : 0.3, transform: [{ rotate: '90deg' }] }}>
          <Icon name="chevronDown" size={20} color={colors.fg} />
        </Pressable>
        <Pressable hitSlop={8} onPress={() => { Haptics.selectionAsync(); setPicking((p) => !p); }} style={styles.calTitleBtn}>
          <Text style={styles.calTitle}>{t('squads.create.monthYear', { month: t(MONTHS[view.getMonth()]!), year: view.getFullYear() })}</Text>
          <View style={{ transform: [{ rotate: picking ? '180deg' : '0deg' }] }}>
            <Icon name="chevronDown" size={16} color={colors.goldSoft} />
          </View>
        </Pressable>
        <Pressable hitSlop={12} disabled={!canNext} onPress={() => move(1)} style={{ opacity: canNext ? 1 : 0.3, transform: [{ rotate: '-90deg' }] }}>
          <Icon name="chevronDown" size={20} color={colors.fg} />
        </Pressable>
      </View>
      {picking ? (
        <View>
          <View style={styles.yearRow}>
            {years.map((y) => (
              <Pressable key={y} onPress={() => { Haptics.selectionAsync(); setView(new Date(y, view.getMonth(), 1)); }} style={[styles.yearChip, y === view.getFullYear() && styles.yearOn]}>
                <Text style={[styles.yearText, y === view.getFullYear() && { color: colors.ink }]}>{y}</Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.calGrid}>
            {MONTHS.map((m, i) => {
              const ok = monthOk(view.getFullYear(), i);
              const on = i === view.getMonth();
              return (
                <Pressable key={m} disabled={!ok} onPress={() => { Haptics.selectionAsync(); setView(new Date(view.getFullYear(), i, 1)); setPicking(false); }} style={styles.monthCell}>
                  <View style={[styles.monthPill, on && styles.calDayOn]}>
                    <Text style={[styles.calNum, !ok && { color: colors.dim, opacity: 0.45 }, on && { color: colors.ink }]}>{t(`${m}.short` as Key)}</Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : (
        <>
      <View style={styles.calRow}>
        {WEEKDAYS.map((w, i) => (
          <Text key={i} style={styles.calWeekday}>{t(w)}</Text>
        ))}
      </View>
      <View style={styles.calGrid}>
        {cells.map((d, i) => {
          if (!d) return <View key={i} style={styles.calCell} />;
          const ok = d >= today && d <= last;
          const on = same(d, value);
          return (
            <Pressable key={i} disabled={!ok} onPress={() => onChange(d)} style={styles.calCell}>
              <View style={[styles.calDay, on && styles.calDayOn, !on && same(d, today) && styles.calToday]}>
                <Text style={[styles.calNum, !ok && { color: colors.dim, opacity: 0.45 }, on && { color: colors.ink }]}>{d.getDate()}</Text>
              </View>
            </Pressable>
          );
        })}
      </View>
        </>
      )}
    </View>
  );
}

const Label = ({ children }: { children: string }) => <Text style={styles.label}>{children}</Text>;

function Stepper({ value, onUp, onDown }: { value: string; onUp: () => void; onDown: () => void }) {
  return (
    <View style={styles.stepper}>
      <Pressable hitSlop={10} onPress={onUp}>
        <View style={{ transform: [{ rotate: "180deg" }] }}><Icon name="chevronDown" size={22} color={colors.mute} /></View>
      </Pressable>
      <Text style={styles.timeText}>{value}</Text>
      <Pressable hitSlop={10} onPress={onDown}>
        <Icon name="chevronDown" size={22} color={colors.mute} />
      </Pressable>
    </View>
  );
}

function Toggle({ title, sub, value, onChange, last }: { title: string; sub: string; value: boolean; onChange: (v: boolean) => void; last?: boolean }) {
  return (
    <View style={[styles.toggle, !last && styles.rule]}>
      <View style={{ flex: 1 }}>
        <Text style={styles.toggleTitle}>{title}</Text>
        <Text style={styles.toggleSub}>{sub}</Text>
      </View>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: colors.goldSoft, false: 'rgba(255,255,255,0.14)' }} />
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
  picked: { marginTop: 8, fontFamily: fonts.bold, fontSize: 13, color: colors.up },
  chosen: { height: 64, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 18, backgroundColor: colors.card },
  change: { fontFamily: fonts.bold, fontSize: 14, color: colors.goldSoft },
  results: { marginTop: 4 },
  result: { height: 52, flexDirection: 'row', alignItems: 'center', gap: 12 },
  stockDot: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  stockDotText: { fontFamily: fonts.extrabold, fontSize: 14, color: '#fff' },
  chipText: { fontFamily: fonts.bold, fontSize: 15, color: colors.fg },
  muted: { fontFamily: fonts.medium, fontSize: 14, color: colors.mute },
  warn: { marginTop: 8, fontFamily: fonts.medium, fontSize: 13, color: colors.down },
  sum: { marginTop: 8, fontFamily: fonts.medium, fontSize: 13, color: colors.mute },
  cal: { padding: 14, borderRadius: 22, backgroundColor: colors.card },
  calHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 6, marginBottom: 10 },
  calTitleBtn: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  yearRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  yearChip: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.07)' },
  yearOn: { backgroundColor: colors.goldSoft },
  yearText: { fontFamily: fonts.bold, fontSize: 15, color: colors.fg },
  monthCell: { width: '25%', height: 52, alignItems: 'center', justifyContent: 'center' },
  monthPill: { width: 64, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  calTitle: { fontFamily: fonts.extrabold, fontSize: 16, color: colors.fg },
  calRow: { flexDirection: 'row' },
  calWeekday: { width: '14.2857%', textAlign: 'center', fontFamily: fonts.semibold, fontSize: 12, color: colors.mute, paddingBottom: 6 },
  calGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  calCell: { width: '14.2857%', height: 42, alignItems: 'center', justifyContent: 'center' },
  calDay: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  calDayOn: { backgroundColor: colors.goldSoft },
  calToday: { borderWidth: 1, borderColor: 'rgba(217,208,174,0.5)' },
  calNum: { fontFamily: fonts.bold, fontSize: 15, color: colors.fg },
  timeRow: { marginTop: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14 },
  stepper: { alignItems: 'center', gap: 4 },
  timeText: { fontFamily: fonts.extrabold, fontSize: 38, letterSpacing: 1, color: colors.fg },
  colon: { fontFamily: fonts.extrabold, fontSize: 34, color: colors.mute, marginTop: -2 },
  card: { marginTop: 22, paddingHorizontal: 18, borderRadius: 24, backgroundColor: colors.card },
  toggle: { paddingVertical: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  rule: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.1)' },
  toggleTitle: { fontFamily: fonts.bold, fontSize: 16, color: colors.fg },
  toggleSub: { marginTop: 2, fontFamily: fonts.medium, fontSize: 13, color: colors.mute },
  hint: { marginBottom: 10, textAlign: 'center', fontFamily: fonts.medium, fontSize: 13, color: colors.mute },
  footer: { paddingHorizontal: 20 },
});
