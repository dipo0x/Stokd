import { useStockCompany, useStockIcons } from '@/features/stocks/useStockIcons';
import { useStockNames } from '@/lib/stockNames';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { Image, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/Icon';
import { OptionSheet } from '@/components/OptionSheet';
import { tickerOf } from '@/features/home/format';
import { paletteFor, TickerBadge } from '@/features/home/TickerBadge';
import { dollars } from '@/features/home/numbers';
import { useQuery } from '@/lib/cache';
import { useT, type Key } from '@/lib/i18n';
import type { MySquad, OpenSquad } from '@/lib/api';
import { queries } from '@/lib/queries';
import { colors, fonts, tracking } from '@/theme';

import { SeatBar } from './SeatBar';
import { useCountdown } from './useCountdown';

const DAY = 24 * 3600 * 1000;
/** The same soft glow as Home behind the header; black everywhere else. */
const GLOW =
  'radial-gradient(90% 55% at 55% 0%, rgba(118,96,120,0.55), rgba(118,96,120,0) 75%), radial-gradient(60% 40% at 0% 10%, rgba(150,120,80,0.28), rgba(150,120,80,0) 70%), linear-gradient(180deg, rgba(44,36,40,0.55), rgba(12,11,10,0) 90%)';
const CARD_W = 236;

const SORTS = [
  { id: 'full', label: 'squads.sort.full' },
  { id: 'ending', label: 'squads.sort.ending' },
  { id: 'cheap', label: 'squads.sort.cheap' },
] as const satisfies readonly { id: string; label: Key }[];
type Sort = (typeof SORTS)[number]['id'];
type Tab = 'explore' | 'active' | 'completed';

const fill = (s: OpenSquad) => s.seatsTaken / Math.max(1, s.seats);
const almostFull = (s: OpenSquad) => s.seatsLeft === 1 || fill(s) >= 0.6;
const endingSoon = (s: OpenSquad, now: number) => new Date(s.deadline).getTime() - now < DAY;

/** The Squads tab: a coloured header with what's filling and your stake, then Explore, Active and Completed. */
export function SquadsScreen() {
  useStockNames();
  const t = useT();
  const insets = useSafeAreaInsets();
  const scroll = useRef<ScrollViewInstance>(null);
  const allY = useRef(0);
  const me = useQuery(queries.me()).data ?? null;
  const open = useQuery(queries.openSquads());
  const mine = useQuery(me?.address ? queries.mySquads(me.address, 'open') : null);
  const filled = useQuery(me?.address ? queries.mySquads(me.address, 'filled') : null);
  const refunded = useQuery(me?.address ? queries.mySquads(me.address, 'refunded') : null);
  const [tab, setTab] = useState<Tab>('explore');
  const [sort, setSort] = useState<Sort>('full');
  const [sortOpen, setSortOpen] = useState(false);
  const [q, setQ] = useState('');
  const [searching, setSearching] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const squads = open.data ?? (open.error ? [] : null);

  const now = Date.now();
  const closest = useMemo(() => (squads ?? []).filter(almostFull).sort((a, b) => fill(b) - fill(a)).slice(0, 8), [squads]);
  const ending = useMemo(
    () => (squads ?? []).filter((s) => endingSoon(s, now)).sort((a, b) => +new Date(a.deadline) - +new Date(b.deadline)).slice(0, 8),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [squads],
  );
  const all = useMemo(() => {
    if (!squads) return null;
    const needle = q.trim().toLowerCase();
    const list = needle
      ? squads.filter((s) => tickerOf(s).toLowerCase().includes(needle) || (s.stock.name ?? '').toLowerCase().includes(needle))
      : squads;
    if (sort === 'ending') return [...list].sort((a, b) => +new Date(a.deadline) - +new Date(b.deadline));
    if (sort === 'cheap') return [...list].sort((a, b) => Number(BigInt(a.seatPrice) - BigInt(b.seatPrice)));
    return [...list].sort((a, b) => fill(b) - fill(a));
  }, [squads, sort, q]);

  const seatsOpen = (squads ?? []).reduce((n, s) => n + s.seatsLeft, 0);
  const myOpen = mine.data ?? [];
  const staked = myOpen.reduce((n, s) => n + BigInt(s.seatPrice), 0n);
  const done = useMemo(
    () => [...(filled.data ?? []), ...(refunded.data ?? [])].sort((a, b) => +new Date(b.deadline) - +new Date(a.deadline)),
    [filled.data, refunded.data],
  );

  const showAll = (s: Sort) => {
    Haptics.selectionAsync();
    setSort(s);
    scroll.current?.scrollTo({ y: allY.current, animated: true });
  };

  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([open.refresh(), mine.refresh(), filled.refresh(), refunded.refresh()]);
    setRefreshing(false);
  };

  return (
    <View style={styles.root}>
      {/* Home's glow behind the header. */}
      <View pointerEvents="none" style={styles.backTop} />
      <ScrollView
        ref={scroll}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ flexGrow: 1 }}
        refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.mute} onRefresh={refresh} />}
      >
        {/* Header */}
        <View style={[styles.hero, { paddingTop: insets.top + 18 }]}>
          <View style={styles.heroTop}>
            <View style={{ flex: 1 }}>
              <Text style={styles.heroTitle}>{t('squads.list.title')}</Text>
              <Text style={styles.heroSub} numberOfLines={1}>{t('squads.hero.sub')}</Text>
            </View>
            <View style={styles.heroPill}>
              <HeroIcon icon="search" label={t('squads.list.search')} onPress={() => { setTab('explore'); setSearching((v) => !v); }} />
              <View style={styles.heroPillRule} />
              <HeroIcon icon="trophy" label={t('squads.list.leaderboard')} onPress={() => router.push('/ranks')} />
              <View style={styles.heroPillRule} />
              <HeroIcon icon="plus" label={t('squads.startSquad')} onPress={() => router.push('/squad/new')} />
            </View>
          </View>

          <View style={styles.live}>
            <View style={styles.liveDot} />
            <Text style={styles.liveText}>{t('squads.hero.live', { n: squads?.length ?? 0, seats: seatsOpen })}</Text>
          </View>

          <Text style={styles.yoursLabel}>{t('squads.hero.yours')}</Text>
          <View style={styles.yoursRow}>
            {hidden ? (
              <View style={styles.dots}>
                {[0, 1, 2, 3].map((i) => <View key={i} style={styles.dot} />)}
              </View>
            ) : (
              <Text style={styles.yours}>{dollars(staked.toString())}</Text>
            )}
            <Pressable accessibilityRole="button" accessibilityLabel={t(hidden ? 'squads.hero.show' : 'squads.hero.hide')} hitSlop={12} onPress={() => setHidden((h) => !h)}>
              <Icon name={hidden ? 'eyeOff' : 'eye'} size={20} color="rgba(255,255,255,0.75)" strokeWidth={1.9} />
            </Pressable>
          </View>
        </View>

        {/* Sheet */}
        <View style={styles.sheet}>
          <View style={styles.tabs}>
            {(['explore', 'active', 'completed'] as const).map((k) => (
              <Pressable
                key={k}
                accessibilityRole="button"
                accessibilityState={{ selected: tab === k }}
                onPress={() => {
                  Haptics.selectionAsync();
                  setTab(k);
                }}
                style={[styles.tab, tab === k && styles.tabOn]}
              >
                <Text style={[styles.tabText, tab === k && styles.tabTextOn]}>{t(`squads.tab.${k}` as Key)}</Text>
              </Pressable>
            ))}
          </View>

          {tab === 'explore' && (
            <>
              {searching && (
                <View style={styles.search}>
                  <Icon name="search" size={18} color={colors.mute} strokeWidth={2} />
                  <TextInput
                    autoFocus
                    value={q}
                    onChangeText={setQ}
                    placeholder={t('squads.list.search')}
                    placeholderTextColor={colors.dim}
                    style={styles.searchInput}
                    returnKeyType="search"
                    autoCorrect={false}
                    autoCapitalize="none"
                  />
                  <Pressable accessibilityLabel={t('squads.list.clear')} hitSlop={10} onPress={() => { setQ(''); setSearching(false); }}>
                    <Icon name="close" size={16} color={colors.mute} strokeWidth={2.2} />
                  </Pressable>
                </View>
              )}

              {!q && closest.length > 0 && (
                <Section title={t('squads.section.full')} sub={t('squads.section.fullSub')} onMore={() => showAll('full')}>
                  <Carousel squads={closest} />
                </Section>
              )}
              {!q && ending.length > 0 && (
                <Section title={t('squads.section.ending')} sub={t('squads.section.endingSub')} onMore={() => showAll('ending')}>
                  <Carousel squads={ending} />
                </Section>
              )}

              {!q && (
                <Pressable accessibilityRole="button" onPress={() => router.push('/nearby')} style={({ pressed }) => [styles.near, pressed && { opacity: 0.85 }]}>
                  <View style={styles.nearIcon}>
                    <Icon name="pin" size={20} color={colors.goldSoft} strokeWidth={2} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.nearTitle}>{t('squads.section.near')}</Text>
                    <Text style={styles.nearSub}>{t('squads.section.nearSub')}</Text>
                  </View>
                  <Icon name="chevronRight" size={18} color={colors.mute} />
                </Pressable>
              )}

              <View onLayout={(e) => (allY.current = e.nativeEvent.layout.y)}>
                <View style={styles.sectionHead}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.sectionTitle}>{t('squads.section.all')}</Text>
                    <Text style={styles.sectionSub}>{t(SORTS.find((s) => s.id === sort)!.label)}</Text>
                  </View>
                  <Pressable accessibilityRole="button" accessibilityLabel={t('squads.list.sort')} onPress={() => setSortOpen(true)} style={styles.round}>
                    <Icon name="sliders" size={18} color={colors.fg} strokeWidth={1.9} />
                  </Pressable>
                </View>
                <View style={styles.list}>
                  {all?.map((s) => <SquadRow key={s.id} squad={s} />)}
                  {all === null && <Text style={styles.note}>{t('squads.loading')}</Text>}
                  {all?.length === 0 && (
                    <Empty
                      icon="users"
                      title={q ? t('squads.list.noMatch') : t('squads.list.noneFilling')}
                      sub={q ? t('squads.list.noMatchNote', { query: q.trim() }) : t('squads.list.emptyNote')}
                      action={q ? undefined : { label: t('squads.startSquad'), onPress: () => router.push('/squad/new') }}
                    />
                  )}
                </View>
              </View>

              {!q && (
                <Section title={t('squads.section.coming')} sub={t('squads.section.comingSub')}>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.carousel}>
                    {(['squads.list.coming.weekly', 'squads.list.coming.baskets', 'squads.list.coming.earnings'] as const).map((k) => (
                      <View key={k} style={styles.soon}>
                        <Text style={styles.soonTitle}>{t(k)}</Text>
                        <View style={styles.soonTag}><Text style={styles.soonTagText}>{t('squads.soon')}</Text></View>
                      </View>
                    ))}
                  </ScrollView>
                </Section>
              )}
            </>
          )}

          {tab === 'active' && (
            <View style={styles.list}>
              {myOpen.map((s) => <SquadRow key={s.id} squad={s} />)}
              {mine.data && myOpen.length === 0 && (
                <Empty
                  icon="users"
                  title={t('squads.active.emptyTitle')}
                  sub={t('squads.active.emptySub')}
                  action={{ label: t('squads.startSquad'), onPress: () => router.push('/squad/new') }}
                />
              )}
            </View>
          )}

          {tab === 'completed' && (
            <View style={styles.list}>
              {done.map((s) => <SquadRow key={s.id} squad={s} done />)}
              {filled.data && refunded.data && done.length === 0 && (
                <Empty icon="check" title={t('squads.completed.emptyTitle')} sub={t('squads.completed.emptySub')} />
              )}
            </View>
          )}
        </View>
      </ScrollView>

      <OptionSheet
        visible={sortOpen}
        title={t('squads.sort.title')}
        options={SORTS.map((s) => ({ id: s.id, label: t(s.label) }))}
        selected={sort}
        onSelect={(id) => setSort(id as Sort)}
        onClose={() => setSortOpen(false)}
      />
    </View>
  );
}

function HeroIcon({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        onPress();
      }}
      style={({ pressed }) => [styles.heroIcon, pressed && { opacity: 0.6 }]}
    >
      <Icon name={icon} size={icon === 'plus' ? 16 : 19} color="#FFFFFF" strokeWidth={2.2} />
    </Pressable>
  );
}

function Section({ title, sub, onMore, children }: { title: string; sub: string; onMore?: () => void; children: React.ReactNode }) {
  const t = useT();
  return (
    <View>
      <View style={styles.sectionHead}>
        <View style={{ flex: 1 }}>
          <Text style={styles.sectionTitle}>{title}</Text>
          <Text style={styles.sectionSub}>{sub}</Text>
        </View>
        {onMore && (
          <Pressable accessibilityRole="button" accessibilityLabel={t('squads.section.seeAll')} onPress={onMore} style={styles.round}>
            <Icon name="arrowRight" size={17} color={colors.fg} strokeWidth={2} />
          </Pressable>
        )}
      </View>
      {children}
    </View>
  );
}

function Carousel({ squads }: { squads: OpenSquad[] }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToInterval={CARD_W + 12} decelerationRate="fast" contentContainerStyle={styles.carousel}>
      {squads.map((s) => <BigCard key={s.id} squad={s} />)}
    </ScrollView>
  );
}

/** Ribbon text for a card, or null. */
function ribbonOf(s: OpenSquad, urgent: boolean): Key | null {
  if (s.seatsLeft === 1) return 'squads.status.lastSeat';
  if (urgent) return 'squads.status.endingSoon';
  return null;
}

/** The carousel card: the stock's colour block with its logo, then the squad in three lines. */
function BigCard({ squad }: { squad: OpenSquad }) {
  const t = useT();
  const ticker = tickerOf(squad);
  const iconOf = useStockIcons();
  const companyOf = useStockCompany();
  const cd = useCountdown(squad.deadline);
  const p = paletteFor(ticker);
  const icon = iconOf(squad.stock.address);
  const company = squad.stock.name ?? companyOf(squad.stock.address);
  const ribbon = ribbonOf(squad, cd.urgent);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('squads.card.a11y', { ticker, price: dollars(squad.seatPrice), taken: squad.seatsTaken, seats: squad.seats, time: cd.text })}
      onPress={() => {
        Haptics.selectionAsync();
        router.push({ pathname: '/squad/[id]', params: { id: squad.id } });
      }}
      style={({ pressed }) => [styles.big, pressed && { transform: [{ scale: 0.98 }] }]}
    >
      <View style={[styles.bigTop, { backgroundColor: p.to }]}>
        {/* The company's own logo, blown up and softened, behind the crisp one. */}
        {icon && <Image source={{ uri: icon }} blurRadius={28} style={styles.bigBackdrop} accessibilityIgnoresInvertColors />}
        {icon && <View style={styles.bigShade} />}
        <View style={styles.bigLogo}>
          <TickerBadge ticker={ticker} size={56} icon={icon} />
        </View>
        {ribbon && (
          <View style={styles.ribbon}>
            <Text style={styles.ribbonText}>{t(ribbon)}</Text>
          </View>
        )}
      </View>
      <View style={styles.bigBody}>
        <Text style={styles.bigTitle} numberOfLines={1}>{t('squads.card.title', { ticker })}</Text>
        <Text style={styles.bigName} numberOfLines={1}>{company ?? t('squads.tokenizedOnBase')}</Text>
        <View style={styles.bigMeta}>
          <Text style={styles.bigMetaText}>{dollars(squad.seatPrice)}</Text>
          <View style={styles.sep} />
          <Icon name="users" size={14} color={colors.subtle} strokeWidth={2} />
          <Text style={styles.bigMetaText}>{t('squads.card.taken', { n: squad.seatsTaken, m: squad.seats })}</Text>
        </View>
        <View style={styles.bigFoot}>
          <Icon name="arrowUp" size={14} color={colors.up} strokeWidth={2.4} />
          <Text style={styles.bigFootText}>
            {t(squad.seatsLeft === 1 ? 'squads.card.seatsLeft.one' : 'squads.card.seatsLeft.other', { n: squad.seatsLeft })}
          </Text>
          <Text style={[styles.bigTime, cd.urgent && { color: colors.down }]}>{cd.text}</Text>
        </View>
      </View>
    </Pressable>
  );
}

/** A row in the full list, and in Active and Completed. */
function SquadRow({ squad, done }: { squad: OpenSquad | MySquad; done?: boolean }) {
  const t = useT();
  const ticker = tickerOf(squad);
  const iconOf = useStockIcons();
  const cd = useCountdown(squad.deadline);
  const status = 'status' in squad ? squad.status : 'open';
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        Haptics.selectionAsync();
        router.push({ pathname: '/squad/[id]', params: { id: squad.id } });
      }}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.85 }]}
    >
      <View style={styles.rowTop}>
        <TickerBadge ticker={ticker} size={46} icon={iconOf(squad.stock.address)} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.rowTitle} numberOfLines={1}>{t('squads.card.title', { ticker })}</Text>
          <Text style={styles.rowSub} numberOfLines={1}>
            {dollars(squad.seatPrice)} · {t('squads.nOfM', { n: squad.seatsTaken, m: squad.seats })}
          </Text>
        </View>
        {done ? (
          <View style={[styles.doneTag, status === 'refunded' && { backgroundColor: 'rgba(255,255,255,0.08)' }]}>
            <Text style={[styles.doneText, status === 'refunded' && { color: colors.subtle }]}>
              {t(status === 'refunded' ? 'squads.done.refunded' : 'squads.done.bought')}
            </Text>
          </View>
        ) : (
          <Text style={[styles.rowTime, cd.urgent && { color: colors.down }]}>{cd.text}</Text>
        )}
      </View>
      {!done && <SeatBar seats={squad.seats} taken={squad.seatsTaken} />}
    </Pressable>
  );
}

function Empty({ icon, title, sub, action }: { icon: IconName; title: string; sub: string; action?: { label: string; onPress: () => void } }) {
  return (
    <View style={styles.empty}>
      <View style={styles.emptyBadge}>
        <Icon name={icon} size={26} color={colors.goldSoft} strokeWidth={2} />
      </View>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.note}>{sub}</Text>
      {action && (
        <Pressable accessibilityRole="button" onPress={action.onPress} style={({ pressed }) => [styles.emptyBtn, pressed && { opacity: 0.85 }]}>
          <Text style={styles.emptyBtnText}>{action.label}</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  backTop: { position: 'absolute', top: 0, left: 0, right: 0, height: 620, backgroundImage: GLOW },

  hero: { paddingHorizontal: 22, paddingBottom: 58 },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroTitle: { fontFamily: fonts.extrabold, fontSize: 32, letterSpacing: tracking(-3.5, 32), color: '#FFFFFF' },
  heroSub: { marginTop: 4, fontFamily: fonts.semibold, fontSize: 15, color: 'rgba(255,255,255,0.85)' },
  heroPill: { height: 50, paddingHorizontal: 6, borderRadius: 25, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)', backgroundColor: 'rgba(255,255,255,0.05)' },
  heroIcon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  heroPillRule: { width: 1, height: 20, backgroundColor: 'rgba(255,255,255,0.25)' },
  live: { marginTop: 30, alignSelf: 'flex-start', height: 38, paddingHorizontal: 14, borderRadius: 19, flexDirection: 'row', alignItems: 'center', gap: 9, backgroundColor: 'rgba(255,255,255,0.08)' },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.up },
  liveText: { fontFamily: fonts.bold, fontSize: 14.5, color: '#FFFFFF' },
  yoursLabel: { marginTop: 24, fontFamily: fonts.semibold, fontSize: 13.5, color: 'rgba(255,255,255,0.75)' },
  yoursRow: { marginTop: 6, flexDirection: 'row', alignItems: 'center', gap: 12, height: 40 },
  yours: { fontFamily: fonts.extrabold, fontSize: 32, letterSpacing: tracking(-3, 32), color: '#FFFFFF' },
  dots: { flexDirection: 'row', gap: 9 },
  dot: { width: 18, height: 18, borderRadius: 9, backgroundColor: '#FFFFFF' },

  sheet: { flexGrow: 1, marginTop: -30, minHeight: 700, paddingTop: 22, paddingBottom: 140, borderTopLeftRadius: 32, borderTopRightRadius: 32, backgroundColor: colors.bg, borderTopWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.08)' },
  tabs: { marginHorizontal: 20, flexDirection: 'row', gap: 10 },
  tab: { flex: 1, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.07)' },
  tabOn: { backgroundColor: colors.pill },
  tabText: { fontFamily: fonts.bold, fontSize: 15.5, color: colors.subtle },
  tabTextOn: { color: colors.ink },

  search: { marginHorizontal: 20, marginTop: 16, height: 50, paddingHorizontal: 16, borderRadius: 25, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: 'rgba(255,255,255,0.06)' },
  searchInput: { flex: 1, height: '100%', fontFamily: fonts.medium, fontSize: 15.5, color: colors.fg },

  sectionHead: { marginHorizontal: 20, marginTop: 30, flexDirection: 'row', alignItems: 'center', gap: 12 },
  sectionTitle: { fontFamily: fonts.extrabold, fontSize: 21, letterSpacing: tracking(-2, 21), color: colors.fg },
  sectionSub: { marginTop: 3, fontFamily: fonts.medium, fontSize: 14, color: colors.mute },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.07)' },
  carousel: { paddingHorizontal: 20, paddingTop: 16, gap: 12 },

  big: { width: CARD_W, borderRadius: 22, overflow: 'hidden', backgroundColor: colors.card },
  bigTop: { height: 124, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  bigBackdrop: { position: 'absolute', top: -40, left: -40, right: -40, bottom: -40, transform: [{ scale: 1.4 }] },
  bigShade: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.22)' },
  bigLogo: { borderRadius: 32, borderWidth: 3, borderColor: 'rgba(255,255,255,0.9)', overflow: 'hidden' },
  ribbon: { position: 'absolute', top: 18, right: -34, width: 136, paddingVertical: 4, alignItems: 'center', backgroundColor: '#FF6B5E', transform: [{ rotate: '40deg' }] },
  ribbonText: { fontFamily: fonts.extrabold, fontSize: 10.5, letterSpacing: 0.8, color: '#FFFFFF', textTransform: 'uppercase' },
  bigBody: { padding: 15, gap: 4 },
  bigTitle: { fontFamily: fonts.bold, fontSize: 17, letterSpacing: tracking(-1, 17), color: colors.fg },
  bigName: { fontFamily: fonts.medium, fontSize: 13, color: colors.mute },
  bigMeta: { marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 6 },
  bigMetaText: { fontFamily: fonts.semibold, fontSize: 14.5, color: colors.fg },
  sep: { width: 4, height: 4, borderRadius: 2, backgroundColor: colors.dim, marginHorizontal: 3 },
  bigFoot: { marginTop: 4, flexDirection: 'row', alignItems: 'center', gap: 5 },
  bigFootText: { flex: 1, fontFamily: fonts.bold, fontSize: 14.5, color: colors.up },
  bigTime: { fontFamily: fonts.semibold, fontSize: 12.5, color: colors.mute },

  near: { marginHorizontal: 20, marginTop: 26, padding: 16, borderRadius: 20, flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: colors.card },
  nearIcon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(217,208,174,0.12)' },
  nearTitle: { fontFamily: fonts.bold, fontSize: 16, color: colors.fg },
  nearSub: { marginTop: 2, fontFamily: fonts.medium, fontSize: 13.5, color: colors.mute },

  list: { marginHorizontal: 20, marginTop: 16, gap: 10 },
  row: { padding: 15, borderRadius: 20, gap: 13, backgroundColor: colors.card },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowTitle: { fontFamily: fonts.bold, fontSize: 16.5, letterSpacing: tracking(-1, 16.5), color: colors.fg },
  rowSub: { marginTop: 2, fontFamily: fonts.medium, fontSize: 13.5, color: colors.mute },
  rowTime: { fontFamily: fonts.semibold, fontSize: 13.5, color: colors.subtle, fontVariant: ['tabular-nums'] },
  doneTag: { paddingHorizontal: 10, height: 26, borderRadius: 13, justifyContent: 'center', backgroundColor: 'rgba(47,213,116,0.15)' },
  doneText: { fontFamily: fonts.bold, fontSize: 12.5, color: colors.up },

  soon: { width: 168, height: 92, padding: 15, borderRadius: 20, justifyContent: 'space-between', backgroundColor: colors.card },
  soonTitle: { fontFamily: fonts.bold, fontSize: 15.5, color: colors.fg },
  soonTag: { alignSelf: 'flex-start', paddingHorizontal: 9, height: 22, borderRadius: 11, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  soonTagText: { fontFamily: fonts.bold, fontSize: 11.5, color: colors.subtle },

  empty: { alignItems: 'center', gap: 10, paddingVertical: 34, paddingHorizontal: 16, borderRadius: 24, backgroundColor: colors.card },
  emptyBadge: { width: 64, height: 64, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(217,208,174,0.16)', transform: [{ rotate: '8deg' }], marginBottom: 6 },
  emptyTitle: { fontFamily: fonts.extrabold, fontSize: 19, letterSpacing: tracking(-2, 19), color: colors.fg },
  note: { textAlign: 'center', fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, color: colors.mute },
  emptyBtn: { marginTop: 6, height: 44, paddingHorizontal: 20, borderRadius: 22, justifyContent: 'center', backgroundColor: colors.pill },
  emptyBtnText: { fontFamily: fonts.bold, fontSize: 14.5, color: colors.ink },
});
