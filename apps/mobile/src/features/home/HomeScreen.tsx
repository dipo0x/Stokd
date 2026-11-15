import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassIconButton } from '@/components/GlassIconButton';
import { Icon } from '@/components/Icon';
import { Person } from '@/features/avatars/Person';
import { BoostedStocks } from '@/features/boost/BoostedStocks';
import { useStocks } from '@/features/stocks/useStocks';
import { ApiError, signOut } from '@/lib/api';
import { useQuery } from '@/lib/cache';
import { queries } from '@/lib/queries';
import { ease, useKeyframes } from '@/motion';
import { colors, fonts, tracking } from '@/theme';

import { Change } from './Change';
import { Marquee } from './Marquee';
import { ExploreRow } from './ExploreRow';
import { splitDollars } from './format';
import { dollars, marketStatus } from './numbers';
import { HOT_CARD_WIDTH, HotStockCard, StockRow, TickerChip } from './StockCards';

/** Fades a section up into place, staggered by `delay` seconds. */
function Reveal({ delay, children }: { delay: number; children: ReactNode }) {
  const opacity = useKeyframes([[delay, 0], [delay + 0.45, 1]], true);
  const y = useKeyframes([[delay, 16], [delay + 0.55, 0, ease.out]], true);
  const style = useAnimatedStyle(() => ({ opacity: opacity.value, transform: [{ translateY: y.value }] }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

const TABS = ['Stocks', 'Squads', 'Watchlist'] as const;
type Tab = (typeof TABS)[number];

export function HomeScreen() {
  const insets = useSafeAreaInsets();
  const me = useQuery(queries.me());
  const user = me.data ?? null;
  const balance = useQuery(queries.balance());
  const portfolio = useQuery(user?.handle ? queries.portfolio(user.handle) : null);
  const open = useQuery(queries.openSquads());
  const boosts = useQuery(queries.boosts());
  const squads = open.data ?? (open.error ? [] : null);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<Tab>('Stocks');
  const { stocks, error: stocksError, load: loadStocks, watch, toggleWatch } = useStocks();
  const market = useMemo(() => marketStatus(), []);

  useEffect(() => {
    const err = me.error;
    if (!(err instanceof ApiError)) return;
    // Session gone or never finished: back to onboarding, which knows where to resume.
    if (err.status === 401) signOut().then(() => router.replace('/'));
    else if (err.code === 'no_profile') router.replace('/');
  }, [me.error]);

  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([me.refresh(), balance.refresh(), portfolio.refresh(), open.refresh(), boosts.refresh(), loadStocks()]);
    setRefreshing(false);
  };

  const cash = BigInt(balance.data ?? '0');
  const invested = BigInt(portfolio.data?.invested ?? '0');
  const { whole, cents } = splitDollars((cash + invested).toString());
  const perf = portfolio.data?.performance ?? null;

  const priced = useMemo(() => (stocks ?? []).filter((s) => s.price), [stocks]);
  // Hot = the biggest real moves in the last 24 hours, up or down.
  const hot = useMemo(
    () => [...priced].sort((a, b) => Math.abs(b.price?.change24hPct ?? 0) - Math.abs(a.price?.change24hPct ?? 0)).slice(0, 5),
    [priced],
  );
  const list = useMemo(() => {
    if (tab === 'Watchlist') return (stocks ?? []).filter((s) => watch.includes(s.address));
    return (stocks ?? []).slice(0, 12);
  }, [stocks, tab, watch]);

  const openStock = (address: string) => router.push({ pathname: '/stock/[address]', params: { address } });

  return (
    <View style={styles.root}>
      <View pointerEvents="none" style={styles.tint} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.mute} />}
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: 40 }}
      >
        <Reveal delay={0}>
          <View style={styles.top}>
            <Pressable accessibilityRole="button" accessibilityLabel="Settings" onPress={() => router.push('/settings')}>
              <Person avatar={user?.avatar} size={42} />
            </Pressable>
            <View style={styles.topRight}>
              <GlassIconButton icon="search" accessibilityLabel="Search" onPress={() => router.push('/search')} />
              <GlassIconButton icon="bell" accessibilityLabel="Notifications" onPress={() => Haptics.selectionAsync()} />
            </View>
          </View>
        </Reveal>

        <Reveal delay={0.08}>
          <View style={styles.hero}>
            <View style={styles.balanceRow}>
              <Text style={styles.amount} accessibilityLabel={`Total $${whole}.${cents}`}>
                ${whole}
                <Text style={styles.cents}>.{cents}</Text>
              </Text>
              <View style={styles.actions}>
                <Pressable accessibilityRole="button" accessibilityLabel="Add money" onPress={() => router.push('/add-money')} style={({ pressed }) => [styles.action, pressed && { opacity: 0.6 }]}>
                  <MoneyIn />
                </Pressable>
                <View style={styles.actionRule} />
                <Pressable accessibilityRole="button" accessibilityLabel="Receive" onPress={() => router.push('/add-money/receive')} style={({ pressed }) => [styles.action, pressed && { opacity: 0.6 }]}>
                  <Icon name="qr" size={19} color={colors.fg} strokeWidth={2} />
                </Pressable>
              </View>
            </View>

            <View style={styles.breakdown}>
              <Pressable onPress={() => router.push('/add-money')} style={styles.chip}>
                <Icon name="wallet" size={15} color={colors.goldSoft} strokeWidth={1.9} />
                <Text style={styles.pillText}>{dollars(cash)}</Text>
              </Pressable>
              <Pressable onPress={() => router.push('/portfolio')} style={styles.chip}>
                <Icon name="chart" size={15} color={colors.up} strokeWidth={1.9} />
                <Text style={styles.pillText}>{dollars(invested)}</Text>
              </Pressable>
              {perf?.dayChangePct != null && <Change pct={perf.dayChangePct} suffix="today" size={13} />}
            </View>
            {cash + invested > 0n && (
              <View style={styles.split}>
                <View style={[styles.splitCash, { flex: Number(cash) || 0 }]} />
                <View style={[styles.splitStocks, { flex: Number(invested) || 0 }]} />
              </View>
            )}
            <View style={styles.shortcuts}>
              <Pressable accessibilityRole="button" hitSlop={8} onPress={() => router.push('/squads')} style={styles.shortcut}><Icon name="users" size={16} color={colors.mute} strokeWidth={1.9} /><Text style={styles.shortcutText}>Squads</Text></Pressable>
              <Pressable accessibilityRole="button" hitSlop={8} onPress={() => router.push('/ranks')} style={styles.shortcut}><Icon name="trophy" size={16} color={colors.mute} strokeWidth={1.9} /><Text style={styles.shortcutText}>Ranks</Text></Pressable>
            </View>
          </View>
        </Reveal>

        <Reveal delay={0.16}>
          <View style={styles.sectionHead}>
            <View>
              <Text style={styles.h2}>Hot stocks</Text>
              {market.open ? (
                <Text style={styles.sub}>Biggest moves in the last 24 hours</Text>
              ) : (
                <View style={styles.marketPill}>
                  <Icon name="moon" size={13} color={colors.goldSoft} strokeWidth={2} />
                  <Text style={styles.marketText}>{market.detail.split('.')[0]}</Text>
                </View>
              )}
            </View>
          </View>
          {hot.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              snapToInterval={HOT_CARD_WIDTH + 12}
              decelerationRate="fast"
              contentContainerStyle={styles.carousel}
            >
              {hot.map((s) => (
                <HotStockCard key={s.address} stock={s} onPress={() => openStock(s.address)} />
              ))}
            </ScrollView>
          ) : (
            <Text style={styles.empty}>
              {stocks === null ? 'Loading stocks…' : stocksError ? 'Can’t reach Stokd. Pull down to retry.' : 'No live prices right now.'}
            </Text>
          )}

          {priced.length > 0 && (
            <View style={styles.strip}>
              <Marquee>
                {priced.map((s) => (
                  <TickerChip key={s.address} stock={s} onPress={() => openStock(s.address)} />
                ))}
              </Marquee>
            </View>
          )}
        </Reveal>

        <Reveal delay={0.2}>
          <BoostedStocks pools={boosts.data?.pools ?? []} />
        </Reveal>

        <Reveal delay={0.24}>
          <View style={styles.sectionHead}>
            <Text style={styles.h2}>Explore</Text>
            <Text accessibilityRole="button" onPress={() => router.navigate('/stocks')} style={styles.seeAll}>
              See all
            </Text>
          </View>
          <View style={styles.tabs}>
            {TABS.map((t) => (
              <Text
                key={t}
                accessibilityRole="button"
                accessibilityState={{ selected: tab === t }}
                onPress={() => {
                  Haptics.selectionAsync();
                  setTab(t);
                }}
                style={[styles.tabChip, tab === t ? styles.tabOn : styles.tabOff]}
              >
                {t}
              </Text>
            ))}
          </View>

          <View style={styles.list}>
            {tab === 'Squads' ? (
              <>
                {(squads ?? []).slice(0, 8).map((s) => (
                  <ExploreRow key={s.id} squad={s} onPress={() => router.push({ pathname: '/squad/[id]', params: { id: s.id } })} />
                ))}
                {squads !== null && squads.length === 0 && (
                  <Text style={styles.emptyInline}>No open squads yet. Start one from any stock.</Text>
                )}
              </>
            ) : (
              <>
                {list.map((s) => (
                  <StockRow
                    key={s.address}
                    stock={s}
                    watched={watch.includes(s.address)}
                    onToggleWatch={tab === 'Watchlist' ? () => toggleWatch(s.address) : undefined}
                    onPress={() => openStock(s.address)}
                  />
                ))}
                {stocks !== null && list.length === 0 && (
                  <Text style={styles.emptyInline}>
                    {tab === 'Watchlist' ? 'Star a stock on its page to watch it here.' : 'Nothing to show.'}
                  </Text>
                )}
              </>
            )}
          </View>
        </Reveal>
      </ScrollView>
    </View>
  );
}

/** A gold coin that keeps dropping into a tray: money coming in. */
function MoneyIn() {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withRepeat(withTiming(1, { duration: 1700, easing: Easing.in(Easing.quad) }), -1);
  }, [t]);
  const coin = useAnimatedStyle(() => ({
    opacity: t.value < 0.15 ? t.value / 0.15 : t.value > 0.85 ? (1 - t.value) / 0.15 : 1,
    transform: [{ translateY: -9 + t.value * 12 }],
  }));
  return (
    <View style={{ width: 22, height: 22, alignItems: 'center', justifyContent: 'flex-end' }}>
      <Animated.View style={[{ position: 'absolute', top: 2, width: 7, height: 7, borderRadius: 4, backgroundColor: colors.goldSoft }, coin]} />
      <Icon name="tray" size={22} color={colors.fg} strokeWidth={1.9} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  tint: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 520,
    backgroundImage:
      'radial-gradient(85% 50% at 88% 0%, rgba(184,140,92,0.42), rgba(184,140,92,0) 72%), radial-gradient(70% 40% at 0% 18%, rgba(110,84,66,0.3), rgba(110,84,66,0) 75%), linear-gradient(180deg, rgba(104,84,66,0.42), rgba(96,80,66,0) 85%)',
  },
  top: { marginHorizontal: 20, marginTop: 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  topRight: { flexDirection: 'row', alignItems: 'center', gap: 10 },

  hero: { marginHorizontal: 20, marginTop: 20, gap: 6 },
  balanceRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  amount: { flexShrink: 1, fontFamily: fonts.extrabold, fontSize: 38, letterSpacing: tracking(-4, 38), color: '#FFFFFF' },
  cents: { fontFamily: fonts.bold, fontSize: 22, letterSpacing: tracking(-2, 22), color: colors.mute },
  shortcuts: { marginTop: 14, flexDirection: 'row', gap: 22 },
  shortcut: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  shortcutText: { fontFamily: fonts.semibold, fontSize: 14, color: colors.subtle },
  breakdown: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  actions: { height: 40, flexDirection: 'row', alignItems: 'center', borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.16)' },
  actionRule: { width: StyleSheet.hairlineWidth, height: 18, backgroundColor: 'rgba(255,255,255,0.22)' },
  action: { width: 48, height: 40, alignItems: 'center', justifyContent: 'center' },
  chip: { height: 32, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 7, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.08)' },
  split: { marginTop: 14, height: 5, flexDirection: 'row', gap: 3, borderRadius: 3, overflow: 'hidden' },
  splitCash: { backgroundColor: colors.goldSoft, borderRadius: 3 },
  splitStocks: { backgroundColor: colors.up, borderRadius: 3 },
  splitEmpty: { flex: 1, borderRadius: 3, borderWidth: 1, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.18)' },
  marketPill: { marginTop: 6, alignSelf: 'flex-start', height: 28, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.08)' },
  marketText: { fontFamily: fonts.semibold, fontSize: 12.5, color: colors.subtle },
  pillText: { fontFamily: fonts.semibold, fontSize: 13, color: colors.subtle },
  dotSep: { fontFamily: fonts.bold, fontSize: 13, color: colors.dim },

  sectionHead: { marginHorizontal: 20, marginTop: 24, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  h2: { fontFamily: fonts.extrabold, fontSize: 19, letterSpacing: tracking(-2, 19), color: colors.fg },
  sub: { marginTop: 2, fontFamily: fonts.medium, fontSize: 13, color: colors.mute },
  seeAll: { fontFamily: fonts.semibold, fontSize: 14, color: colors.goldSoft },

  carousel: { paddingHorizontal: 20, paddingTop: 14, gap: 12 },
  strip: { paddingTop: 22 },

  tabs: { marginHorizontal: 20, marginTop: 14, flexDirection: 'row', gap: 8 },
  tabChip: { overflow: 'hidden', height: 34, lineHeight: 34, paddingHorizontal: 15, borderRadius: 17, fontFamily: fonts.bold, fontSize: 13.5 },
  tabOn: { backgroundColor: colors.pill, color: colors.ink },
  tabOff: { backgroundColor: 'rgba(255,255,255,0.08)', color: colors.fg },

  list: { marginHorizontal: 20, marginTop: 8 },
  empty: { marginHorizontal: 20, marginTop: 14, fontFamily: fonts.medium, fontSize: 14, color: colors.mute },
  emptyInline: { marginTop: 14, fontFamily: fonts.medium, fontSize: 14, color: colors.mute },
});
