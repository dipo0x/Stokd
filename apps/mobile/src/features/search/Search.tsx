import { useStockIcons } from '@/features/stocks/useStockIcons';
import { useStockNames } from '@/lib/stockNames';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Ambient, type Glow } from '@/components/Ambient';
import { Icon } from '@/components/Icon';
import { Person } from '@/features/avatars/Person';
import { dollars } from '@/features/home/numbers';
import { StockRow } from '@/features/home/StockCards';
import { paletteFor, TickerBadge } from '@/features/home/TickerBadge';
import { compactDollars, timeLeft, tickerOf } from '@/features/home/format';
import { useT } from '@/lib/i18n';
import { searchUsers, type OpenSquad, type PublicUser, type Stock } from '@/lib/api';
import { useQuery } from '@/lib/cache';
import { queries } from '@/lib/queries';
import { colors, fonts, tracking, vivid } from '@/theme';

import { finishPicking, takePreselected } from './picker';
import { clearRecent, loadRecent, rememberSearch } from './recent';

const glows: Glow[] = [
  { x: -80, y: -140, width: 420, height: 320, color: 'rgba(139,124,255,0.35)', blur: 130 },
  { x: 180, y: -100, width: 300, height: 260, color: 'rgba(255,122,200,0.22)', blur: 120 },
];

// Each person gets a steady accent from their handle so lists feel colourful, not uniform.
const accents = [vivid.violet, vivid.mint, vivid.coral, vivid.sky, vivid.amber, vivid.pink];
const accentFor = (handle: string | null) => {
  let h = 0;
  for (const c of handle ?? '') h = (h * 31 + c.charCodeAt(0)) % accents.length;
  return accents[h]!;
};

function PersonRow({
  user,
  note,
  picking,
  chosen,
  onPress,
}: {
  user: PublicUser;
  note?: string;
  picking: boolean;
  chosen: boolean;
  onPress: () => void;
}) {
  const t = useT();
  const accent = accentFor(user.handle);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={chosen ? t('search.personAdded', { handle: String(user.handle) }) : String(user.handle)}
      onPress={onPress}
      style={({ pressed }) => [styles.row, { backgroundImage: `linear-gradient(100deg, ${accent}26, rgba(26,25,23,0) 70%)` }, pressed && { opacity: 0.75 }]}
    >
      <Person avatar={user.avatar} size={46} />
      <View style={styles.rowText}>
        <Text style={styles.rowTitle}>@{user.handle}</Text>
        {note ? <Text style={styles.rowNote}>{note}</Text> : null}
      </View>
      {picking ? (
        <View style={[styles.addPill, chosen && { backgroundColor: vivid.mint }]}>
          {chosen ? (
            <Icon name="check" size={14} color={colors.ink} strokeWidth={2.8} />
          ) : (
            <Icon name="plus" size={12} color={colors.fg} strokeWidth={2.6} />
          )}
          <Text style={[styles.addText, chosen && { color: colors.ink }]}>{chosen ? t('search.added') : t('search.add')}</Text>
        </View>
      ) : (
        <Icon name="chevronRight" size={18} color={colors.mute} />
      )}
    </Pressable>
  );
}

function SquadRow({ squad }: { squad: OpenSquad }) {
  const t = useT();
  const ticker = tickerOf(squad);
  const iconOf = useStockIcons();
  const p = paletteFor(ticker);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: '/squad/[id]', params: { id: squad.id } })}
      style={({ pressed }) => [
        styles.row,
        { backgroundImage: `linear-gradient(100deg, ${p.tint}, ${colors.card} 75%)` },
        pressed && { opacity: 0.75 },
      ]}
    >
      <TickerBadge ticker={ticker} size={46} icon={iconOf(squad.stock.address)} />
      <View style={styles.rowText}>
        <Text style={styles.rowTitle}>{t('search.squadTitle', { ticker })}</Text>
        <Text style={styles.rowNote}>
          {t('search.squadSeats', { taken: squad.seatsTaken, seats: squad.seats, timeLeft: timeLeft(squad.deadline) })}
        </Text>
      </View>
      <Text style={styles.price}>{compactDollars(BigInt(squad.seatPrice))}</Text>
    </Pressable>
  );
}

export function Search() {
  useStockNames();
  const t = useT();
  const insets = useSafeAreaInsets();
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const picking = mode === 'pick';

  const [query, setQuery] = useState('');
  const [people, setPeople] = useState<PublicUser[] | null>(null);
  const suggested = useQuery(queries.recommended());
  const recommended = suggested.data ?? (suggested.error ? [] : null);
  const [recent, setRecent] = useState<PublicUser[]>([]);
  const squads = useQuery(queries.openSquads()).data ?? [];
  const stocksQuery = useQuery(queries.stocks());
  const stocks = stocksQuery.data ?? null;
  const [chosen, setChosen] = useState<string[]>(takePreselected);

  useEffect(() => {
    loadRecent().then(setRecent);
  }, []);

  const q = query.trim().replace(/^@/, '');
  // Clearing the box clears the results (while rendering, not after).
  if (!q && people !== null) setPeople(null);
  useEffect(() => {
    if (!q) return;
    const controller = new AbortController();
    // Small delay so typing doesn't fire a request per keystroke.
    const timer = setTimeout(() => {
      searchUsers(q, controller.signal)
        .then(setPeople)
        .catch(() => {});
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [q]);

  // The server already orders priced stocks by today's move, so the top of the list is what's trending.
  const trending = useMemo(() => (stocks ?? []).slice(0, 6), [stocks]);
  const stockResults = useMemo(() => {
    if (!q || !stocks) return [];
    const needle = q.toLowerCase();
    return stocks.filter((s) => s.symbol.toLowerCase().includes(needle) || s.name.toLowerCase().includes(needle)).slice(0, 8);
  }, [q, stocks]);
  const openStock = (s: Stock) => router.push({ pathname: '/stock/[address]', params: { address: s.address } });
  const retry = () => {
    void suggested.refresh();
    void stocksQuery.refresh();
  };

  const stockMatches = useMemo(
    () => (q ? squads.filter((s) => (s.stock.symbol ?? '').toLowerCase().includes(q.toLowerCase())) : []),
    [q, squads],
  );

  const choose = (user: PublicUser) => {
    if (!user.handle) return;
    Haptics.selectionAsync();
    if (picking) {
      setChosen((prev) => (prev.includes(user.handle!) ? prev.filter((h) => h !== user.handle) : [...prev, user.handle!]));
      return;
    }
    rememberSearch(user);
    router.push({ pathname: '/u/[handle]', params: { handle: user.handle } });
  };

  const paste = async () => {
    Haptics.selectionAsync();
    const text = await Clipboard.getStringAsync();
    if (text) setQuery(text.trim());
  };

  const close = () => {
    if (picking) finishPicking(chosen);
    router.back();
  };

  const showing = q ? 'results' : 'idle';

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Ambient glows={glows} />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingTop: insets.top + 24, paddingBottom: 130 + insets.bottom, paddingHorizontal: 20 }}
      >
        <Text style={styles.title}>{picking ? t('search.titlePick') : t('search.title')}</Text>
        {picking && <Text style={styles.sub}>{t('search.pickSub')}</Text>}

        {showing === 'idle' && (
          <>
            {recent.length > 0 && (
              <>
                <View style={styles.sectionRow}>
                  <Text style={styles.h2}>{t('search.recent')}</Text>
                  <Text
                    accessibilityRole="button"
                    onPress={() => {
                      clearRecent();
                      setRecent([]);
                    }}
                    style={styles.clear}
                  >
                    {t('search.clear')}
                  </Text>
                </View>
                {recent.map((u) => (
                  <PersonRow key={u.address} user={u} picking={picking} chosen={chosen.includes(u.handle ?? '')} onPress={() => choose(u)} />
                ))}
              </>
            )}

            <Text style={[styles.h2, styles.sectionGap]}>{recent.length ? t('search.alsoWorth') : t('search.topInvestors')}</Text>
            {recommended === null && <Text style={styles.muted}>{t('search.findingPeople')}</Text>}
            {recommended?.length === 0 && (
              <Text style={styles.muted}>
                {suggested.error ? `${t('search.peopleError')} ` : t('search.noPeople')}
                {!!suggested.error && (
                  <Text accessibilityRole="button" onPress={retry} style={styles.clear}>
                    {t('stocks.tryAgain')}
                  </Text>
                )}
              </Text>
            )}
            {recommended
              ?.filter((u) => !recent.some((r) => r.address === u.address))
              .map((u) => (
                <PersonRow
                  key={u.address}
                  user={u}
                  note={
                    BigInt(u.invested) > 0n
                      ? t(u.stocks === 1 ? 'search.invested.one' : 'search.invested.other', { amount: dollars(u.invested), n: u.stocks })
                      : u.squads > 0
                        ? t(u.squads === 1 ? 'search.squadCount.one' : 'search.squadCount.other', { n: u.squads })
                        : t('search.newHere')
                  }
                  picking={picking}
                  chosen={chosen.includes(u.handle ?? '')}
                  onPress={() => choose(u)}
                />
              ))}

            {!picking && (
              <>
                <Text style={[styles.h2, styles.sectionGap]}>{t('search.trending')}</Text>
                {stocks === null && <Text style={styles.muted}>{stocksQuery.error ? `${t('search.stocksError')} ` : t('search.findingStocks')}
                  {!!stocksQuery.error && (
                    <Text accessibilityRole="button" onPress={retry} style={styles.clear}>
                      {t('stocks.tryAgain')}
                    </Text>
                  )}
                </Text>}
                {trending.map((s) => (
                  <StockRow key={s.address} stock={s} onPress={() => openStock(s)} />
                ))}
              </>
            )}
          </>
        )}

        {showing === 'results' && (
          <>
            <Text style={[styles.h2, styles.sectionGap]}>{t('search.people')}</Text>
            {people === null && <Text style={styles.muted}>{t('search.searching')}</Text>}
            {people?.length === 0 && <Text style={styles.muted}>{t('search.noMatch', { q })}</Text>}
            {people?.map((u) => (
              <PersonRow key={u.address} user={u} picking={picking} chosen={chosen.includes(u.handle ?? '')} onPress={() => choose(u)} />
            ))}
            {!picking && stockResults.length > 0 && (
              <>
                <Text style={[styles.h2, styles.sectionGap]}>{t('search.stocks')}</Text>
                {stockResults.map((s) => (
                  <StockRow key={s.address} stock={s} onPress={() => openStock(s)} />
                ))}
              </>
            )}
            {!picking && stockMatches.length > 0 && (
              <>
                <Text style={[styles.h2, styles.sectionGap]}>{t('search.squads')}</Text>
                {stockMatches.map((s) => (
                  <SquadRow key={s.id} squad={s} />
                ))}
              </>
            )}
          </>
        )}
      </ScrollView>

      <View style={[styles.bar, { bottom: Math.max(insets.bottom, 12) + 6 }]}>
        <View style={styles.input}>
          <Icon name="search" size={20} color={colors.mute} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={picking ? t('search.placeholderPick') : t('search.placeholder')}
            placeholderTextColor={colors.mute}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            style={styles.field}
            accessibilityLabel={t('search.title')}
          />
          <Pressable accessibilityRole="button" onPress={query ? () => setQuery('') : paste} style={styles.paste}>
            <Text style={styles.pasteText}>{query ? t('search.clear') : t('search.paste')}</Text>
          </Pressable>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={picking ? t('search.doneCount', { n: chosen.length }) : t('search.close')}
          onPress={close}
          style={[styles.close, picking && chosen.length > 0 && { backgroundColor: vivid.mint }]}
        >
          {picking && chosen.length > 0 ? (
            <Text style={styles.count}>{chosen.length}</Text>
          ) : (
            <Icon name="close" size={22} color={colors.fg} />
          )}
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  title: { fontFamily: fonts.extrabold, fontSize: 30, letterSpacing: tracking(-3.5, 30), color: colors.fg },
  sub: { marginTop: 6, fontFamily: fonts.medium, fontSize: 14, lineHeight: 14 * 1.4, color: colors.mute },
  sectionRow: { marginTop: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionGap: { marginTop: 26 },
  h2: { marginBottom: 6, fontFamily: fonts.extrabold, fontSize: 20, letterSpacing: tracking(-2.5, 20), color: colors.fg },
  clear: { fontFamily: fonts.semibold, fontSize: 14, color: colors.mute },
  muted: { paddingVertical: 14, fontFamily: fonts.medium, fontSize: 14, color: colors.mute },
  row: {
    marginTop: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderRadius: 22,
    backgroundColor: colors.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.07)',
  },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontFamily: fonts.bold, fontSize: 16, letterSpacing: tracking(-0.5, 16), color: colors.fg },
  rowNote: { fontFamily: fonts.medium, fontSize: 13, color: colors.mute },
  price: { fontFamily: fonts.bold, fontSize: 16, color: colors.fg },
  addPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  addText: { fontFamily: fonts.bold, fontSize: 13, color: colors.fg },
  bar: { position: 'absolute', left: 20, right: 20, flexDirection: 'row', alignItems: 'center', gap: 10 },
  input: {
    flex: 1,
    height: 58,
    paddingLeft: 18,
    paddingRight: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 29,
    backgroundColor: 'rgba(28,26,24,0.92)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.14)',
    boxShadow: '0 14px 36px rgba(0,0,0,0.5)',
  },
  field: { flex: 1, fontFamily: fonts.medium, fontSize: 16, color: colors.fg },
  paste: { height: 42, paddingHorizontal: 16, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  pasteText: { fontFamily: fonts.bold, fontSize: 14, color: colors.fg },
  close: {
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(28,26,24,0.92)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  count: { fontFamily: fonts.extrabold, fontSize: 20, color: colors.ink },
});
