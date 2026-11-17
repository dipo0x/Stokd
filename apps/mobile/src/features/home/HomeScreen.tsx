import * as Clipboard from 'expo-clipboard';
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

import { useCash } from '@/lib/network';
import { BalanceCard } from './BalanceCard';
import { Change } from './Change';
import { Marquee } from './Marquee';
import { ExploreRow } from './ExploreRow';
import { localMoneyUnits, useCurrency } from '@/lib/currency';
import { marketStatus } from './numbers';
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
  useCurrency();
  const insets = useSafeAreaInsets();
  const me = useQuery(queries.me());
  const user = me.data ?? null;
  const { network, cash: cashUnits, refresh: refreshCash } = useCash();
  const testnet = network === 'testnet';
  const portfolio = useQuery(user?.handle ? queries.portfolio(user.handle) : null);
  const open = useQuery(queries.openSquads());
  const boosts = useQuery(queries.boosts());
  const squads = open.data ?? (open.error ? [] : null);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<Tab>('Stocks');
  const [hidden, setHidden] = useState(false);
  const [copied, setCopied] = useState(false);
  const history = useQuery(user?.handle ? queries.portfolioHistory(user.handle, '24h') : null);
  const { stocks, error: stocksError, load: loadStocks, watch, toggleWatch } = useStocks();
  const market = useMemo(() => marketStatus(), []);
  const daySeries = useMemo(() => (testnet ? [] : (history.data ?? [])).map((p) => p.value), [history.data, testnet]);

  useEffect(() => {
    const err = me.error;
    if (!(err instanceof ApiError)) return;
    // Session gone or never finished: back to onboarding, which knows where to resume.
    if (err.status === 401) signOut().then(() => router.replace('/'));
    else if (err.code === 'no_profile') router.replace('/');
  }, [me.error]);

  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([me.refresh(), refreshCash(), portfolio.refresh(), open.refresh(), boosts.refresh(), loadStocks()]);
    setRefreshing(false);
  };

  const cash = cashUnits ?? 0n;
  // Stock holdings and history live on mainnet; test mode shows only the faucet balance.
  const invested = testnet ? 0n : BigInt(portfolio.data?.invested ?? '0');
  const total = localMoneyUnits(cash + invested);
  const dot = total.lastIndexOf('.');
  const whole = total.slice(0, dot);
  const cents = total.slice(dot + 1);
  const perf = testnet ? null : (portfolio.data?.performance ?? null);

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
        alwaysBounceVertical
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.mute} />}
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: 40 }}
      >
        <Reveal delay={0}>
          <View style={styles.top}>
            <Pressable accessibilityRole="button" accessibilityLabel="Settings" onPress={() => router.push('/settings')}>
              <Person avatar={user?.avatar} size={42} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Copy wallet address"
              disabled={!user?.address}
              onPress={() => {
                if (!user?.address) return;
                Clipboard.setStringAsync(user.address);
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                setCopied(true);
                setTimeout(() => setCopied(false), 1400);
              }}
              style={({ pressed }) => [styles.addrPill, pressed && { opacity: 0.6 }]}
            >
              <Icon name={copied ? 'check' : 'wallet'} size={14} color={copied ? colors.up : colors.mute} strokeWidth={2} />
              <Text style={styles.addrText}>{copied ? 'Copied' : user?.address ? `${user.address.slice(0, 5)}…${user.address.slice(-4)}` : '—'}</Text>
            </Pressable>
            <View style={styles.topRight}>
              <GlassIconButton icon="search" accessibilityLabel="Search" onPress={() => router.push('/search')} />
              <GlassIconButton icon="bell" accessibilityLabel="Notifications" onPress={() => router.push('/activity')} />
            </View>
          </View>
        </Reveal>

        <Reveal delay={0.08}>
          <BalanceCard
            whole={whole}
            cents={cents}
            hidden={hidden}
            onToggleHidden={() => setHidden((h) => !h)}
            dayChange={perf?.dayChange != null ? Number(perf.dayChange) / 1e6 : daySeries.length > 1 ? daySeries[daySeries.length - 1]! - daySeries[0]! : null}
            dayChangePct={perf?.dayChangePct ?? (daySeries.length > 1 && daySeries[0]! > 0 ? ((daySeries[daySeries.length - 1]! - daySeries[0]!) / daySeries[0]!) * 100 : null)}
            pnl={perf?.pnl != null ? Number(perf.pnl) / 1e6 : null}
            pnlPct={perf?.pnlPct ?? null}
            series={daySeries}
            onDeposit={() => router.push('/add-money')}
            onReceive={() => router.push('/add-money/receive')}
            onMore={() => router.push('/portfolio')}
            footer={
              <View style={styles.breakdown}>
                <Pressable onPress={() => router.push('/add-money')} style={styles.chip}>
                  <Icon name="wallet" size={15} color={colors.goldSoft} strokeWidth={1.9} />
                  <Text style={styles.pillText}>{hidden ? '••••' : localMoneyUnits(cash)}</Text>
                </Pressable>
                <Pressable onPress={() => router.push('/portfolio')} style={styles.chip}>
                  <Icon name="chart" size={15} color={colors.up} strokeWidth={1.9} />
                  <Text style={styles.pillText}>{hidden ? '••••' : localMoneyUnits(invested)}</Text>
                </Pressable>
              </View>
            }
          />
        </Reveal>

        <Reveal delay={0.16}>
          <View style={styles.sectionHead}>
            <View>
              <Text style={styles.h2}>Hot stocks</Text>
            </View>
            <View style={styles.marketStatus}>
              <View style={[styles.marketDot, { backgroundColor: market.open ? colors.up : colors.mute }]} />
              <Text style={styles.marketText} numberOfLines={1}>
                {market.detail.split('.')[0]!.replace(/ today/, '').replace(/^Closes in /, 'Closes in ')}
              </Text>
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
      'radial-gradient(70% 45% at 8% 0%, rgba(0,82,255,0.55), rgba(0,82,255,0) 75%), radial-gradient(60% 38% at 100% 6%, rgba(217,208,174,0.28), rgba(217,208,174,0) 75%), linear-gradient(180deg, rgba(10,30,110,0.55), rgba(12,11,10,0) 90%)',
  },
  top: { marginHorizontal: 20, marginTop: 4, flexDirection: 'row', alignItems: 'center', gap: 12 },
  addrPill: { flex: 1, marginRight: 'auto', alignSelf: 'center', height: 32, flexDirection: 'row', alignItems: 'center', gap: 6 },
  addrText: { fontFamily: fonts.semibold, fontSize: 13, letterSpacing: tracking(0.2, 13), color: colors.mute },
  topRight: { flexDirection: 'row', alignItems: 'center', gap: 10 },

  hero: { marginHorizontal: 20, marginTop: 20, gap: 6 },
  balanceRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  amount: { flexShrink: 1, fontFamily: fonts.extrabold, fontSize: 38, letterSpacing: tracking(-4, 38), color: '#FFFFFF' },
  cents: { fontFamily: fonts.bold, fontSize: 22, letterSpacing: tracking(-2, 22), color: colors.mute },
  breakdown: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  actions: { height: 40, flexDirection: 'row', alignItems: 'center', borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.16)' },
  actionRule: { width: StyleSheet.hairlineWidth, height: 18, backgroundColor: 'rgba(255,255,255,0.22)' },
  action: { width: 48, height: 40, alignItems: 'center', justifyContent: 'center' },
  chip: { height: 32, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 7, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.08)' },
  split: { marginTop: 14, height: 5, flexDirection: 'row', gap: 3, borderRadius: 3, overflow: 'hidden' },
  splitCash: { backgroundColor: colors.goldSoft, borderRadius: 3 },
  splitStocks: { backgroundColor: colors.up, borderRadius: 3 },
  splitEmpty: { flex: 1, borderRadius: 3, borderWidth: 1, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.18)' },
  marketStatus: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 3 },
  marketDot: { width: 6, height: 6, borderRadius: 3 },
  marketText: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.mute },
  marketDetail: { fontFamily: fonts.medium, color: colors.mute },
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

  list: { marginHorizontal: 20, marginTop: 8, minHeight: 560 },
  empty: { marginHorizontal: 20, marginTop: 14, fontFamily: fonts.medium, fontSize: 14, color: colors.mute },
  emptyInline: { marginTop: 14, fontFamily: fonts.medium, fontSize: 14, color: colors.mute },
});
