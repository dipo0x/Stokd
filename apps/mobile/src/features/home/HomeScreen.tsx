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
import { SponsorCards } from '@/features/sponsor/SponsorCards';
import { useStocks } from '@/features/stocks/useStocks';
import { ApiError, signOut } from '@/lib/api';
import { useQuery } from '@/lib/cache';
import { useT, type Key } from '@/lib/i18n';
import { queries } from '@/lib/queries';
import { ease, useKeyframes } from '@/motion';
import { colors, fonts, tracking } from '@/theme';

import { useCash } from '@/lib/network';
import { useShake } from '@/lib/shake';
import { useNetWorthSeries } from '@/lib/netWorthLog';
import { ASK_STARTERS } from '@/features/ask/AskScreen';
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
const TAB_LABEL: Record<Tab, Key> = { Stocks: 'home.tab.stocks', Squads: 'home.tab.squads', Watchlist: 'home.tab.watchlist' };

export function HomeScreen() {
  useCurrency();
  const t = useT();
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
  // Shake the phone to hide or show amounts, handy when someone is looking over your shoulder.
  useShake(() => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setHidden((h) => !h);
  });
  const [copied, setCopied] = useState(false);
  const { stocks, error: stocksError, load: loadStocks, watch, toggleWatch } = useStocks();
  // Rebuilt on a language switch, since the words come back translated.
  const market = useMemo(() => marketStatus(), [t]);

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
  const stocksValue = testnet ? 0 : Number(BigInt(portfolio.data?.performance?.value ?? '0')) / 1e6;
  const worth = useNetWorthSeries(user?.address, network, cashUnits === null ? null : Number(cashUnits) / 1e6, stocksValue);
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
            <Pressable accessibilityRole="button" accessibilityLabel={t('home.settings')} onPress={() => router.push('/settings')} style={({ pressed }) => [styles.me, pressed && { opacity: 0.8 }]}>
              <Person avatar={user?.avatar} size={44} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('home.copyAddress')}
              disabled={!user?.address}
              onPress={() => {
                if (!user?.address) return;
                Clipboard.setStringAsync(user.address);
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                setCopied(true);
                setTimeout(() => setCopied(false), 1400);
              }}
              style={({ pressed }) => [styles.addrPill, pressed && { opacity: 0.7 }]}
            >
              <Icon name={copied ? 'check' : 'wallet'} size={16} color={copied ? colors.up : colors.goldSoft} strokeWidth={1.9} />
              <Text style={styles.addrText}>{copied ? t('home.copied') : user?.address ? `${user.address.slice(0, 6)}…${user.address.slice(-4)}` : '—'}</Text>
            </Pressable>
            <View style={styles.topRight}>
              <GlassIconButton icon="search" size={44} accessibilityLabel={t('home.search')} onPress={() => router.push('/search')} />
              <GlassIconButton icon="bell" size={44} accessibilityLabel={t('home.notifications')} onPress={() => router.push('/activity')} />
            </View>
          </View>
        </Reveal>

        <Reveal delay={0.08}>
          <BalanceCard
            whole={whole}
            cents={cents}
            hidden={hidden}
            onToggleHidden={() => setHidden((h) => !h)}
            dayChange={perf?.dayChange != null ? Number(perf.dayChange) / 1e6 : null}
            dayChangePct={perf?.dayChangePct ?? null}
            pnl={perf?.pnl != null ? Number(perf.pnl) / 1e6 : null}
            pnlPct={perf?.pnlPct ?? null}
            series={worth.series}
            marks={worth.marks}
            onDeposit={() => router.push('/add-money')}
            onReceive={() => router.push('/add-money/receive')}
            onMore={() => router.push('/settings')}
            subline={t('home.balance.subline', { cash: localMoneyUnits(cash), invested: localMoneyUnits(invested) })}
          />
          <SponsorCards />
        </Reveal>

        <Reveal delay={0.12}>
          <Pressable accessibilityRole="button" onPress={() => router.push('/ask')} style={({ pressed }) => [styles.ask, pressed && { opacity: 0.8 }]}>
            <View style={styles.askIcon}>
              <Icon name="sparkles" size={18} color={colors.goldSoft} strokeWidth={1.8} />
            </View>
            <Text style={styles.askText}>{t('home.ask')}</Text>
            <Icon name="arrowRight" size={16} color={colors.dim} strokeWidth={2} />
          </Pressable>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.askChips}>
            {ASK_STARTERS.map((q) => (
              <Pressable key={q} accessibilityRole="button" onPress={() => router.push({ pathname: '/ask', params: { q: t(q) } })} style={({ pressed }) => [styles.askChip, pressed && { opacity: 0.7 }]}>
                <Text style={styles.askChipText}>{t(q)}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </Reveal>

        <Reveal delay={0.16}>
          <View style={styles.sectionHead}>
            <View>
              <Text style={styles.h2}>{t('home.hot.title')}</Text>
              <Text style={styles.sub}>{t('home.hot.sub')}</Text>
            </View>
            <View style={styles.marketStatus}>
              <View style={[styles.marketDot, { backgroundColor: market.open ? colors.up : colors.mute }]} />
              <Text style={styles.marketText} numberOfLines={1}>
                {market.short}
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
              {stocks === null ? t('home.loadingStocks') : stocksError ? t('home.offline') : t('home.noPrices')}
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
            <View>
              <Text style={styles.h2}>{t('home.explore.title')}</Text>
              <Text style={styles.sub}>{t('home.explore.sub')}</Text>
            </View>
            <Text accessibilityRole="button" onPress={() => router.navigate('/stocks')} style={styles.seeAll}>
              {t('home.seeAll')}
            </Text>
          </View>
          <View style={styles.tabs}>
            {TABS.map((id) => (
              <Text
                key={id}
                accessibilityRole="button"
                accessibilityState={{ selected: tab === id }}
                onPress={() => {
                  Haptics.selectionAsync();
                  setTab(id);
                }}
                style={[styles.tabChip, tab === id ? styles.tabOn : styles.tabOff]}
              >
                {t(TAB_LABEL[id])}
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
                  <Text style={styles.emptyInline}>{t('home.noSquads')}</Text>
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
                    {tab === 'Watchlist' ? t('home.watchEmpty') : t('home.nothing')}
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
    height: 620,
    backgroundImage:
      'radial-gradient(90% 55% at 55% 0%, rgba(118,96,120,0.55), rgba(118,96,120,0) 75%), radial-gradient(60% 40% at 0% 10%, rgba(150,120,80,0.28), rgba(150,120,80,0) 70%), linear-gradient(180deg, rgba(44,36,40,0.55), rgba(12,11,10,0) 90%)',
  },
  top: { marginHorizontal: 20, marginTop: 4, flexDirection: 'row', alignItems: 'center', gap: 10 },
  addrPill: {
    marginRight: 'auto',
    height: 44,
    paddingHorizontal: 16,
    borderRadius: 22,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  addrText: { fontFamily: fonts.semibold, fontSize: 14, letterSpacing: tracking(0.2, 14), color: colors.fg },
  me: { width: 44, height: 44, borderRadius: 22, overflow: 'hidden' },
  topRight: { flexDirection: 'row', alignItems: 'center', gap: 10 },

  hero: { marginHorizontal: 20, marginTop: 20, gap: 6 },
  balanceRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  amount: { flexShrink: 1, fontFamily: fonts.extrabold, fontSize: 38, letterSpacing: tracking(-4, 38), color: '#FFFFFF' },
  cents: { fontFamily: fonts.bold, fontSize: 22, letterSpacing: tracking(-2, 22), color: colors.mute },
  actions: { height: 40, flexDirection: 'row', alignItems: 'center', borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.16)' },
  actionRule: { width: StyleSheet.hairlineWidth, height: 18, backgroundColor: 'rgba(255,255,255,0.22)' },
  action: { width: 48, height: 40, alignItems: 'center', justifyContent: 'center' },
  marketStatus: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 },
  marketDot: { width: 6, height: 6, borderRadius: 3 },
  marketText: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.mute },
  marketDetail: { fontFamily: fonts.medium, color: colors.mute },

  ask: { marginHorizontal: 20, marginTop: 26, height: 52, paddingLeft: 8, paddingRight: 16, borderRadius: 26, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.08)' },
  askIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(217,208,174,0.12)' },
  askText: { flex: 1, fontFamily: fonts.semibold, fontSize: 15, color: colors.mute },
  askChips: { paddingHorizontal: 20, paddingTop: 10, gap: 8 },
  askChip: { height: 34, paddingHorizontal: 13, borderRadius: 17, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.05)' },
  askChipText: { fontFamily: fonts.semibold, fontSize: 13, color: colors.subtle },
  sectionHead: { marginHorizontal: 20, marginTop: 30, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  h2: { fontFamily: fonts.extrabold, fontSize: 24, letterSpacing: tracking(-2.5, 24), color: colors.fg },
  sub: { marginTop: 2, fontFamily: fonts.medium, fontSize: 14.5, color: colors.mute },
  seeAll: { fontFamily: fonts.semibold, fontSize: 14, color: colors.goldSoft },

  carousel: { paddingHorizontal: 20, paddingTop: 14, gap: 12 },
  strip: { paddingTop: 30 },

  tabs: { marginHorizontal: 20, marginTop: 16, flexDirection: 'row', gap: 8 },
  tabChip: { overflow: 'hidden', height: 40, lineHeight: 40, paddingHorizontal: 18, borderRadius: 20, fontFamily: fonts.bold, fontSize: 14.5 },
  tabOn: { backgroundColor: colors.pill, color: colors.ink },
  tabOff: { backgroundColor: 'rgba(255,255,255,0.06)', color: colors.fg },

  list: { marginHorizontal: 20, marginTop: 8, minHeight: 560 },
  empty: { marginHorizontal: 20, marginTop: 14, fontFamily: fonts.medium, fontSize: 14, color: colors.mute },
  emptyInline: { marginTop: 14, fontFamily: fonts.medium, fontSize: 14, color: colors.mute },
});
