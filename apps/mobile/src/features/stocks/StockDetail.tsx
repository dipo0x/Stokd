import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassIconButton } from '@/components/GlassIconButton';
import { Icon, type IconName } from '@/components/Icon';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Person } from '@/features/avatars/Person';
import { BoostCard } from '@/features/boost/BoostCard';
import { ExploreRow } from '@/features/home/ExploreRow';
import { marketStatus } from '@/features/home/numbers';
import { tickerOfStock } from '@/features/home/StockCards';
import { paletteFor, TickerBadge } from '@/features/home/TickerBadge';
import { loadWatchlist, saveWatchlist } from '@/features/home/watchlist';
import { fetchAlerts, isMint, type ChartRange, type PriceAlert } from '@/lib/api';
import { useQuery } from '@/lib/cache';
import { useT, type Key } from '@/lib/i18n';
import { queries } from '@/lib/queries';
import { colors, fonts, tracking } from '@/theme';

import {
  ago,
  bigNumber,
  bigUsd,
  longDate,
  marketTime,
  pctOf,
  ratio,
  signedPct,
  signedUsd,
  usd,
} from './detail/fmt';
import { AlertsSheet } from './detail/AlertsSheet';
import { useWatching } from './detail/useWatching';
import { ChartSettingsSheet } from './detail/ChartSettingsSheet';
import { DEFAULT_SETTINGS, loadChartSettings, saveChartSettings, type ChartSettings } from './detail/chartSettings';
import { FullscreenChart } from './detail/FullscreenChart';
import { PriceChart } from './detail/PriceChart';
import { PoolCard } from './detail/PoolCard';
import { RangeBar } from './detail/RangeBar';
import { LiveTrades } from './detail/LiveTrades';
import { FlowsSection } from './detail/FlowsSection';
import { ChartSourceLine, HeaderPriceSource } from './detail/PriceSourceLine';
import { MarketSessionChip, MarketSessionNote } from './detail/MarketSession';
import { useLive } from './detail/useLive';
import { QuarterBars } from './detail/QuarterBars';
import { TradeBar, TRADE_BAR_HEIGHT } from './trade/TradeBar';
import { XStockTradeBar } from './trade/XStockTradeBar';
import { GlassChip, GlassGroup } from '@/components/Glass';

type Range = ChartRange | 'LIVE';
const RANGES: { id: Range; label: Key; caption: Key }[] = [
  { id: 'LIVE', label: 'stocks.range.live', caption: 'stocks.range.liveCaption' },
  { id: '1D', label: 'stocks.range.1D', caption: 'stocks.range.pastDay' },
  { id: '1W', label: 'stocks.range.1W', caption: 'stocks.range.pastWeek' },
  { id: '1M', label: 'stocks.range.1M', caption: 'stocks.range.pastMonth' },
  { id: 'ALL', label: 'stocks.range.all', caption: 'stocks.range.sinceListing' },
];

type Metric = 'revenue' | 'netIncome' | 'eps';
const METRICS: { id: Metric; label: Key }[] = [
  { id: 'revenue', label: 'stocks.stats.revenue' },
  { id: 'netIncome', label: 'stocks.stats.netIncome' },
  { id: 'eps', label: 'stocks.stats.eps' },
];

const tone = (v: number | null | undefined) => (v == null ? colors.mute : v >= 0 ? colors.up : colors.down);
const open = (url: string | null | undefined) => url && WebBrowser.openBrowserAsync(url);

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.h2}>{title}</Text>
      {note && <Text style={styles.note}>{note}</Text>}
      {children}
    </View>
  );
}

/** Label on the left, value on the right, hairline between rows. */
function Row({ label, value, color, onPress }: { label: string; value: string; color?: string; onPress?: () => void }) {
  return (
    <Pressable disabled={!onPress} onPress={onPress} style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={[styles.rowValue, color && { color }, onPress && styles.link]} numberOfLines={1}>
        {value}
      </Text>
    </Pressable>
  );
}

/** Open, high, low and change across the live series. */
function summarizeLive(points: { t: number; v: number }[]) {
  const first = points[0]!.v;
  const last = points.at(-1)!.v;
  const values = points.map((p) => p.v);
  return { open: first, high: Math.max(...values), low: Math.min(...values), change: last - first, changePct: ((last - first) / first) * 100 };
}

function Chips<T extends string>({ items, value, onChange }: { items: { id: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <GlassGroup style={styles.chips}>
      {items.map((it) => (
        <GlassChip key={it.id} height={34} label={it.label} selected={value === it.id} onPress={() => onChange(it.id)} />
      ))}
    </GlassGroup>
  );
}

export function StockDetail() {
  const t = useT();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { address } = useLocalSearchParams<{ address: string }>();
  // A stock bought on Solana opens by its mint, which is case-sensitive; Base addresses are kept lowercase.
  const mint = isMint(String(address));
  const addr = mint ? String(address) : String(address).toLowerCase();

  const detailQuery = useQuery(queries.stockDetail(addr));
  const detail = detailQuery.data ?? null;
  const error = !!detailQuery.error;
  // Squads, pools, holders, boosts, alerts and presence all live on Base: a mint has none of them to ask for.
  const squadsQuery = useQuery(mint ? null : queries.stockSquads(addr));
  const squads = squadsQuery.data ?? (squadsQuery.error ? [] : null);
  const [refreshing, setRefreshing] = useState(false);
  const [range, setRange] = useState<Range>('1D');
  const pickedRange = useRef(false);
  // Where this token trades on Base. Tradable stocks get a Live range that moves with the pool.
  const dexMarket = useQuery(mint ? null : queries.stockMarket(addr)).data;
  const tradable = !!dexMarket;
  useEffect(() => {
    if (tradable && !pickedRange.current) setRange('LIVE');
  }, [tradable]);
  // The day chart comes with the page; other ranges load the first time they're picked (or were preloaded).
  const rangeQuery = useQuery(range !== '1D' && range !== 'LIVE' && (detail?.quote?.hasFeed || detail?.chart?.source) ? queries.stockChart(addr, range) : null);
  const [scrub, setScrub] = useState<number | null>(null);
  const [touching, setTouching] = useState(false);
  const live = useLive(addr, tradable && range === 'LIVE', touching || scrub != null);
  // Live only takes over the chart once it has real data; until then (or if it can't load) the day chart shows.
  const liveOk = range === 'LIVE' && !!live.points && live.points.length > 1;
  const [settings, setSettings] = useState<ChartSettings>(DEFAULT_SETTINGS);
  const [full, setFull] = useState(false);
  const [sheet, setSheet] = useState(false);
  const navigation = useNavigation();
  const watching = useWatching(addr, !mint);
  const holdersQuery = useQuery(mint ? null : queries.stockHolders(addr));
  const boostsQuery = useQuery(mint ? null : queries.boosts(addr));
  const holders = holdersQuery.data ?? null;
  const [alerts, setAlerts] = useState<PriceAlert[]>([]);
  const [alertSheet, setAlertSheet] = useState(false);
  // Alerts are checked against the Chainlink NAV on Base.
  const alertsOk = !mint && !!detail?.quote?.hasFeed;
  const loadAlerts = () => (mint ? Promise.resolve() : fetchAlerts(addr).then(setAlerts).catch(() => {}));
  useEffect(() => {
    loadAlerts();
    const timer = setInterval(loadAlerts, 30_000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addr]);
  const waiting = alerts.filter((a) => !a.triggeredAt).length;

  useEffect(() => {
    loadChartSettings().then(setSettings);
  }, []);
  // Dragging right on the chart must never be read as "swipe back". The chart spans the full width,
  // so a drag from its left end is also an edge swipe, and switching the gesture off only while a
  // finger is down is too late. Swipe-back is off on this page; the back button still works.
  useEffect(() => {
    navigation.setOptions({ gestureEnabled: false, fullScreenSwipeEnabled: false });
  }, [navigation]);
  const changeSettings = (next: ChartSettings) => {
    setSettings(next);
    saveChartSettings(next);
  };
  const [metric, setMetric] = useState<Metric>('revenue');
  const [aboutOpen, setAboutOpen] = useState(false);
  const [tokenOpen, setTokenOpen] = useState(false);
  const [watched, setWatched] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = async () => {
    await Promise.all([detailQuery.refresh(), squadsQuery.refresh(), rangeQuery.refresh(), holdersQuery.refresh(), boostsQuery.refresh(), loadAlerts()]);
  };

  useEffect(() => {
    loadWatchlist().then((w) => setWatched(w.includes(addr)));
  }, [addr]);

  const toggleWatch = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const list = await loadWatchlist();
    const next = list.includes(addr) ? list.filter((a) => a !== addr) : [...list, addr];
    await saveWatchlist(next);
    setWatched(next.includes(addr));
  };

  const copyAddress = async () => {
    await Clipboard.setStringAsync(addr);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const chart =
    liveOk
      ? { points: live.points!, summary: summarizeLive(live.points!) }
      : range === '1D' || range === 'LIVE'
        ? detail ? { points: detail.chart.points, summary: detail.quote?.day ?? (detail.chart.points && detail.chart.points.length > 1 ? summarizeLive(detail.chart.points) : null) } : undefined
        : rangeQuery.data;
  const points = chart?.points ?? null;
  const market = useMemo(() => marketStatus(), []);

  const header = (
    <ScreenHeader
      title={detail ? tickerOfStock(detail.stock) : t('stocks.detail.fallbackTitle')}
      right={
        detail && (
          <View style={styles.headerActions}>
            {alertsOk && (
              <GlassIconButton icon="bell" accessibilityLabel={t('stocks.detail.priceAlerts')} onPress={() => setAlertSheet(true)} color={waiting ? '#FFC857' : colors.fg} />
            )}
            <GlassIconButton
              icon="star"
              accessibilityLabel={watched ? t('stocks.detail.unwatch') : t('stocks.detail.watch')}
              onPress={toggleWatch}
              color={watched ? '#FFC857' : colors.fg}
              filled={watched}
            />
          </View>
        )
      }
    />
  );

  if (!detail) {
    return (
      <View style={styles.root}>
        {header}
        {error ? (
          <Text style={styles.center}>{t('stocks.detail.loadError')}</Text>
        ) : (
          <View style={styles.loading} accessibilityRole="progressbar">
            <ActivityIndicator color={colors.goldSoft} />
            <Text style={styles.loadingTitle}>{t('stocks.detail.loadingTitle')}</Text>
            <Text style={styles.loadingSub}>{t('stocks.detail.loadingSub')}</Text>
          </View>
        )}
        {error && (
          <Text accessibilityRole="button" onPress={load} style={styles.retry}>
            {t('stocks.tryAgain')}
          </Text>
        )}
      </View>
    );
  }

  const { stock, quote, stats, token, company, fundamentals: f, news } = detail;
  const chain = detail.chain ?? 'base';
  // Bought on Solana: no Base pool, squads, holders or boosts to show, and the Base token isn't what you'd get.
  const onSolana = mint || chain === 'solana';
  const ticker = tickerOfStock(stock);
  const p = paletteFor(ticker);

  // Headline numbers follow the finger on the chart, otherwise the latest NAV and the range's move.
  const active = scrub != null && points ? points[scrub] : null;
  const shownPrice = active?.v ?? (liveOk ? live.price : null) ?? quote?.nav ?? (detail.price ? Number(detail.price.value) : null);
  // How far the pool trades above or below the Chainlink NAV, as the web header shows it.
  const poolPrice = (liveOk ? live.price : null) ?? dexMarket?.priceUsd ?? null;
  const premium = poolPrice != null && quote?.nav ? ((poolPrice - quote.nav) / quote.nav) * 100 : null;

  const rangeItems = RANGES.filter((r) => r.id !== 'LIVE' || tradable).map((r) => ({ id: r.id, label: t(r.label), live: r.id === 'LIVE' }));
  const pickRange = (r: Range) => {
    pickedRange.current = true;
    setScrub(null);
    setRange(r);
  };
  const rangeSummary = chart?.summary ?? null;
  // With no day chart, the past day's move still comes from the quote (the price source's own 24h change).
  const dayQuote = range === '1D' || range === 'LIVE' ? detail?.quote : null;
  const move = active && points ? active.v - points[0]!.v : (rangeSummary?.change ?? dayQuote?.change24h ?? null);
  const movePct = active && points ? ((active.v - points[0]!.v) / points[0]!.v) * 100 : (rangeSummary?.changePct ?? dayQuote?.change24hPct ?? null);
  const caption = t(range === 'LIVE' && !liveOk ? 'stocks.range.pastDay' : RANGES.find((r) => r.id === range)!.caption);

  const metricData = (f?.quarters ?? []).map((q) => ({ end: q.end, value: q[metric] }));
  const metricFormat = metric === 'eps' ? (v: number) => `$${v.toFixed(2)}` : (v: number) => bigUsd(v).replace(/\.\d+(?=[TBMK])/, '');

  return (
    <View style={styles.root}>
      <View pointerEvents="none" style={[styles.tint, { backgroundImage: `linear-gradient(180deg, ${p.tint}, rgba(12,11,10,0))` }]} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        scrollEnabled={!touching}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={colors.mute}
            onRefresh={async () => {
              setRefreshing(true);
              await load();
              setRefreshing(false);
            }}
          />
        }
        contentContainerStyle={{ paddingBottom: insets.bottom + TRADE_BAR_HEIGHT + 24 + (detail?.chain === 'solana' ? 30 : 0) }}
      >
        {header}

        {/* ---------------------------------------------------------- quote */}
        <View style={styles.hero}>
          <View style={styles.nameRow}>
            <TickerBadge ticker={ticker} size={48} icon={stock.icon} />
            <View style={{ flex: 1 }}>
              <Text style={styles.name} numberOfLines={1}>
                {company?.name ?? stock.name}
              </Text>
              <View style={styles.tickerLine}>
                <Text style={styles.ticker}>{stock.symbol}</Text>
                <MarketSessionChip />
              </View>
            </View>
            {watching != null && watching > 0 && (
              <View style={styles.eye}>
                <Icon name="eye" size={16} color={colors.up} strokeWidth={2} />
                <Text style={styles.liveText}>{watching}</Text>
              </View>
            )}
          </View>

          <Text style={[styles.price, !active && liveOk && live.tick && { color: live.tick === 'up' ? colors.up : colors.down }]}>{usd(shownPrice)}</Text>
          {quote || detail.price ? (
            <View style={styles.moveRow}>
              {movePct != null && <Icon name={movePct >= 0 ? 'arrowUp' : 'arrowDown'} size={16} color={tone(movePct)} strokeWidth={2.6} />}
              <Text style={[styles.move, { color: tone(movePct) }]}>
                {signedUsd(move)} ({signedPct(movePct)})
              </Text>
              <Text style={styles.moveCaption}>{active ? marketTime(active.t) : caption}</Text>
            </View>
          ) : (
            <Text style={styles.moveCaption}>{t('stocks.detail.noFeed')}</Text>
          )}
          {/* A mint's price is its live market price, not a NAV with a timestamp. */}
          {quote?.updatedAt && !active && !mint && (
            <Text style={styles.asOf}>
              {liveOk ? `${t('stocks.detail.livePool')} ` : ''}
              {t('stocks.detail.navAsOf', {
                time: marketTime(Date.parse(quote.updatedAt) / 1000),
                market: market.open ? t('stocks.detail.marketOpen') : t('stocks.detail.marketClosed'),
              })}
            </Text>
          )}
          {!quote && !active && !mint && <HeaderPriceSource price={detail.price} live={liveOk} style={styles.asOf} />}
          {premium != null && !active && (
            <Text style={styles.premium}>{t(premium >= 0 ? 'stocks.detail.premium' : 'stocks.detail.discount', { pct: signedPct(premium, 1) })}</Text>
          )}
          {!active && <MarketSessionNote />}
        </View>

        {(quote?.hasFeed || tradable || !!detail.chart.source) && (
          <View style={styles.chartBlock}>
            {points ? (
              <PriceChart
                points={points}
                width={width}
                height={240}
                settings={settings}
                active={scrub}
                onScrub={setScrub}
                onTouching={setTouching}
                baseline={range === '1D' || (range === 'LIVE' && !liveOk) ? quote?.previous : null}
              />
            ) : (
              <View style={[styles.chartEmpty, { width }]}>
                <Text style={styles.note}>{chart ? t('stocks.detail.notEnoughHistory') : t('stocks.detail.loadingChart')}</Text>
              </View>
            )}
            <View style={styles.rangeRow}>
              <RangeBar
                items={rangeItems}
                value={range}
                onChange={pickRange}
                tools={[
                  { icon: 'expand', label: t('stocks.detail.fullScreen'), onPress: () => setFull(true) },
                  ...(alertsOk
                    ? [{ icon: 'bell' as const, label: t('stocks.detail.priceAlerts'), onPress: () => setAlertSheet(true), color: waiting ? '#FFC857' : undefined }]
                    : []),
                  {
                    icon: 'candles',
                    label: settings.type === 'candles' ? t('stocks.detail.showLine') : t('stocks.detail.showCandles'),
                    on: settings.type === 'candles',
                    onPress: () => changeSettings({ ...settings, type: settings.type === 'candles' ? 'area' : 'candles' }),
                  },
                  { icon: 'sliders', label: t('stocks.chartSettings.title'), onPress: () => setSheet(true) },
                ]}
              />
            </View>
            <ChartSourceLine live={liveOk} chart={range === '1D' || range === 'LIVE' ? detail.chart : { ...detail.chart, source: rangeQuery.data?.source ?? detail.chart.source }} multiplier={token?.multiplier} style={{ marginHorizontal: 20, marginTop: 6 }} />
          </View>
        )}

        <FullscreenChart
          visible={full}
          onClose={() => setFull(false)}
          ticker={ticker}
          price={usd(shownPrice)}
          change={quote ? <Text style={[styles.move, { color: tone(movePct) }]}>{signedUsd(move)} ({signedPct(movePct)})</Text> : null}
          fmt={{ usd, signedUsd, signedPct, time: marketTime, tone }}
          caption={caption}
          points={points}
          settings={settings}
          baseline={range === '1D' || (range === 'LIVE' && !liveOk) ? quote?.previous : null}
          rangeBar={<RangeBar items={rangeItems} value={range} onChange={pickRange} tools={[]} />}
        />
        {alertsOk && (
          <AlertsSheet
            visible={alertSheet}
            ticker={ticker}
            icon={stock.icon}
            address={addr}
            price={quote?.nav ?? null}
            alerts={alerts}
            onChanged={loadAlerts}
            onClose={() => setAlertSheet(false)}
          />
        )}
        <ChartSettingsSheet visible={sheet} settings={settings} onChange={changeSettings} onClose={() => setSheet(false)} />

        {!onSolana && <BoostCard pools={boostsQuery.data?.pools ?? []} ticker={ticker} />}

        {/* ---------------------------------------------------------- key stats */}
        <Section title={t('stocks.stats.title')}>
          <View style={styles.statGrid}>
            {([
              ['clock', t('stocks.stats.prevClose'), usd(quote?.previous)],
              ['span', t('stocks.stats.day'), quote?.day ? `${usd(quote.day.low)} – ${usd(quote.day.high)}` : '—'],
              ['chart', t('stocks.stats.sinceListing'), quote?.sinceListing ? `${usd(quote.sinceListing.low)} – ${usd(quote.sinceListing.high)}` : '—'],
              ['coins', t('stocks.stats.mktCap'), bigUsd(stats.marketCap)],
              ['pie', t('stocks.stats.pe'), ratio(stats.peRatio)],
              ['percent', t('stocks.stats.yield'), stats.dividendYield != null ? `${stats.dividendYield.toFixed(2)}%` : '—'],
              ['dollar', t('stocks.stats.eps'), usd(f?.ttm.eps)],
              ['receipt', t('stocks.stats.revenue'), bigUsd(f?.ttm.revenue)],
              ['arrowUp', t('stocks.stats.netIncome'), bigUsd(f?.ttm.netIncome)],
              ['layers', t('stocks.stats.shares'), bigNumber(f?.sharesOutstanding?.value)],
              ...(onSolana
                ? [['coins', t('stocks.stats.liquidity'), bigUsd(detail.xstock?.liquidityUsd)]]
                : [
                    ['chart', t('stocks.stats.volume'), bigUsd(dexMarket?.volume24hUsd)],
                    ['coins', t('stocks.stats.liquidity'), bigUsd(dexMarket?.liquidityUsd)],
                    ['users', t('stocks.stats.holders'), holders ? holders.count.toLocaleString('en-US') : '—'],
                    ['users', t('stocks.stats.openSquads'), squads ? String(squads.length) : '—'],
                  ]),
            ] as [IconName, string, string][])
              .map(([icon, label, value]) => (
              <View key={label} style={styles.stat}>
                <View style={styles.statHead}>
                  <Icon name={icon} size={13} color={colors.mute} strokeWidth={2} />
                  <Text style={styles.statLabel}>{label}</Text>
                </View>
                <Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit>
                  {value}
                </Text>
              </View>
            ))}
          </View>
          {quote && !mint && (
            <Text style={styles.fine}>
              {t('stocks.stats.navNote')}
            </Text>
          )}
        </Section>

        {dexMarket && (
          <Section title={t('stocks.pool.title')}>
            <PoolCard address={addr} ticker={ticker} decimals={stock.decimals} market={dexMarket} nav={quote?.nav ?? null} />
          </Section>
        )}

        {!mint && <FlowsSection address={addr} />}

        {tradable && (
          <Section title={t('stocks.liveTrades')}>
            <LiveTrades address={addr} />
          </Section>
        )}

        {/* ---------------------------------------------------------- about */}
        {company && (
          <Section title={t('stocks.about.title')}>
            {company.summary && (
              <Text style={styles.body} numberOfLines={aboutOpen ? undefined : 4} onPress={() => setAboutOpen((o) => !o)}>
                {company.summary}
              </Text>
            )}
            {company.summary && (
              <Text style={styles.more} onPress={() => setAboutOpen((o) => !o)}>
                {aboutOpen ? t('stocks.about.showLess') : t('stocks.about.readMore')}
              </Text>
            )}
            <View style={styles.table}>
              {company.ceo && <Row label={t('stocks.about.ceo')} value={company.ceo} />}
              {company.founded && <Row label={t('stocks.about.founded')} value={longDate(company.founded)} />}
              {company.headquarters && <Row label={t('stocks.about.headquarters')} value={company.headquarters} />}
              {company.employees != null && <Row label={t('stocks.about.employees')} value={company.employees.toLocaleString('en-US')} />}
              {company.industry && <Row label={t('stocks.about.industry')} value={company.industry.replace(/^./, (c) => c.toUpperCase())} />}
              {company.website && <Row label={t('stocks.about.website')} value={company.website.replace(/^https?:\/\/(www\.)?|\/$/g, '')} onPress={() => open(company.website)} />}
              {company.wikipediaUrl && <Row label={t('stocks.about.more')} value="Wikipedia" onPress={() => open(company.wikipediaUrl)} />}
            </View>
          </Section>
        )}

        {/* ---------------------------------------------------------- financials */}
        {f && f.quarters.length > 0 && (
          <Section title={t('stocks.fin.title')} note={t('stocks.fin.note')}>
            <Chips items={METRICS.map((m) => ({ id: m.id, label: t(m.label) }))} value={metric} onChange={setMetric} />
            <View style={styles.bars}>
              <QuarterBars data={metricData} format={metricFormat} color={metric === 'eps' ? '#7CC4FF' : metric === 'revenue' ? p.from : colors.up} />
            </View>
            <View style={styles.growthRow}>
              <View style={styles.growth}>
                <Text style={styles.growthLabel}>{t('stocks.fin.revenueYoy')}</Text>
                <Text style={[styles.growthValue, { color: tone(f.growth.revenue) }]}>{signedPct(f.growth.revenue, 1)}</Text>
              </View>
              <View style={styles.growth}>
                <Text style={styles.growthLabel}>{t('stocks.fin.netIncomeYoy')}</Text>
                <Text style={[styles.growthValue, { color: tone(f.growth.netIncome) }]}>{signedPct(f.growth.netIncome, 1)}</Text>
              </View>
            </View>

            <Text style={styles.h3}>{t('stocks.fin.ttm')}</Text>
            <View style={styles.table}>
              <Row label={t('stocks.stats.revenue')} value={bigUsd(f.ttm.revenue)} />
              <Row
                label={t('stocks.fin.grossProfit')}
                value={`${bigUsd(f.ttm.grossProfit)}${pctOf(f.ttm.grossProfit, f.ttm.revenue) != null ? `  ·  ${pctOf(f.ttm.grossProfit, f.ttm.revenue)!.toFixed(1)}%` : ''}`}
              />
              <Row
                label={t('stocks.fin.operatingIncome')}
                value={`${bigUsd(f.ttm.operatingIncome)}${pctOf(f.ttm.operatingIncome, f.ttm.revenue) != null ? `  ·  ${pctOf(f.ttm.operatingIncome, f.ttm.revenue)!.toFixed(1)}%` : ''}`}
              />
              <Row
                label={t('stocks.stats.netIncome')}
                color={tone(f.ttm.netIncome)}
                value={`${bigUsd(f.ttm.netIncome)}${pctOf(f.ttm.netIncome, f.ttm.revenue) != null ? `  ·  ${pctOf(f.ttm.netIncome, f.ttm.revenue)!.toFixed(1)}%` : ''}`}
              />
              <Row label={t('stocks.fin.rnd')} value={bigUsd(f.ttm.researchAndDevelopment)} />
              <Row label={t('stocks.fin.dilutedEps')} value={usd(f.ttm.eps)} />
              <Row label={t('stocks.fin.dividends')} value={usd(f.ttm.dividendsPerShare)} />
            </View>

            {f.balance && (
              <>
                <Text style={styles.h3}>{t('stocks.fin.balance', { date: longDate(f.balance.asOf) })}</Text>
                <View style={styles.table}>
                  <Row label={t('stocks.fin.cash')} value={bigUsd(f.balance.cash)} />
                  <Row label={t('stocks.fin.assets')} value={bigUsd(f.balance.assets)} />
                  <Row label={t('stocks.fin.liabilities')} value={bigUsd(f.balance.liabilities)} />
                  <Row label={t('stocks.fin.equity')} value={bigUsd(f.balance.equity)} />
                </View>
              </>
            )}
          </Section>
        )}

        {/* ---------------------------------------------------------- squads */}
        {!onSolana && (
          <Section title={t('stocks.squads.title', { ticker })} note={t('stocks.squads.note')}>
            <View>
              {squads?.map((s) => (
                <ExploreRow key={s.id} squad={s} onPress={() => router.push({ pathname: '/squad/[id]', params: { id: s.id } })} />
              ))}
              {squads !== null && squads.length === 0 && (
                <View style={styles.empty}>
                  <Icon name="users" size={22} color={colors.goldSoft} />
                  <Text style={styles.emptyText}>{t('stocks.squads.none', { ticker })}</Text>
                </View>
              )}
            </View>
          </Section>
        )}

        {/* ---------------------------------------------------------- holders */}
        {holders && !onSolana && (
          <Section title={t('stocks.holders.title')} note={t('stocks.holders.note')}>
            {holders.holders.length === 0 ? (
              <View style={styles.empty}>
                <Icon name="users" size={22} color={colors.goldSoft} />
                <Text style={styles.emptyText}>{t('stocks.holders.none', { ticker })}</Text>
              </View>
            ) : (
              holders.holders.map((h, i) => {
                // Share of what Stokd members hold between them, as on the web.
                const share = (h.tokens / (holders.holders.reduce((a, x) => a + x.tokens, 0) || 1)) * 100;
                return (
                  <Pressable
                    key={h.address}
                    disabled={!h.handle}
                    onPress={() => h.handle && router.push({ pathname: '/u/[handle]', params: { handle: h.handle } })}
                    style={styles.holder}
                  >
                    <Text style={styles.rank}>{i + 1}</Text>
                    <Person avatar={h.avatar} size={36} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.holderName} numberOfLines={1}>
                        {h.handle ? `@${h.handle}` : `${h.address.slice(0, 6)}…${h.address.slice(-4)}`}
                      </Text>
                      <View style={styles.shareRow}>
                        <View style={styles.shareBar}>
                          <View style={[styles.shareFill, { width: `${share}%` }]} />
                        </View>
                        <Text style={styles.holderTokens}>{share.toFixed(1)}%</Text>
                      </View>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={styles.holderValue}>{h.value != null ? bigUsd(h.value) : '—'}</Text>
                      <Text style={styles.holderTokens}>{t('stocks.holders.tokens', { amount: h.tokens.toLocaleString('en-US', { maximumFractionDigits: 3 }) })}</Text>
                    </View>
                  </Pressable>
                );
              })
            )}
          </Section>
        )}

        {/* ---------------------------------------------------------- news */}
        {news && news.length > 0 && (
          <Section title={t('stocks.news')}>
            {news.map((n) => (
              <Pressable key={n.url} onPress={() => open(n.url)} style={({ pressed }) => [styles.news, pressed && { opacity: 0.7 }]}>
                <Text style={styles.newsMeta}>
                  {n.source ?? t('stocks.news')} · {ago(n.publishedAt)}
                </Text>
                <Text style={styles.newsTitle} numberOfLines={3}>
                  {n.title}
                </Text>
              </Pressable>
            ))}
          </Section>
        )}

        {/* ---------------------------------------------------------- token */}
        {token && !onSolana && (
          <Section title={t('stocks.token.title')}>
            <View style={styles.table}>
              <Row label={t('stocks.token.circulation')} value={token.totalSupply != null ? token.totalSupply.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '—'} />
              <Row label={t('stocks.token.onchainValue')} value={bigUsd(token.onchainValue)} />
              <Row label={t('stocks.token.sharesPerToken')} value={token.multiplier.toFixed(6)} />
              <Row label={t('stocks.token.firstMinted')} value={longDate(token.firstMint)} />
              {token.isin && <Row label={t('stocks.token.isinStock')} value={token.isin} />}
              {token.adgmIsin && <Row label={t('stocks.token.isinToken')} value={token.adgmIsin} />}
              <Row label={t('stocks.token.contract')} value={copied ? t('stocks.token.copied') : `${addr.slice(0, 8)}…${addr.slice(-6)}`} onPress={copyAddress} />
              {token.pausedFeatures.length > 0 && <Row label={t('stocks.token.paused')} value={token.pausedFeatures.join(', ')} color={colors.down} />}
            </View>
            {token.description && (
              <>
                <Text style={[styles.body, { marginTop: 14 }]} numberOfLines={tokenOpen ? undefined : 3} onPress={() => setTokenOpen((o) => !o)}>
                  {token.description}
                </Text>
                <Text style={styles.more} onPress={() => setTokenOpen((o) => !o)}>
                  {tokenOpen ? t('stocks.about.showLess') : t('stocks.about.readMore')}
                </Text>
              </>
            )}
          </Section>
        )}

        <View style={styles.sources}>
          <Text style={styles.fine}>
            {t('stocks.sources.note')}
          </Text>
          <View style={styles.sourceLinks}>
            {detail.sources.price && <Text style={styles.sourceLink} onPress={() => open(detail.sources.price)}>{t('stocks.sources.price')}</Text>}
            {detail.sources.financials && <Text style={styles.sourceLink} onPress={() => open(detail.sources.financials)}>{t('stocks.sources.sec')}</Text>}
            <Text style={styles.sourceLink} onPress={() => open(detail.sources.token)}>{t('stocks.sources.token')}</Text>
          </View>
        </View>
      </ScrollView>
      {onSolana ? (
        // Bought on Solana: Buy goes through its xStock (there's no Sell for these).
        detail.xstock && (
          <XStockTradeBar
            mint={detail.xstock.mint}
            ticker={ticker}
            name={company?.name ?? stock.name}
            icon={stock.icon}
            price={quote?.nav ?? null}
            pageAddress={stock.address}
            pageDecimals={stock.decimals}
          />
        )
      ) : (
        <TradeBar stock={{ address: stock.address, symbol: stock.symbol, decimals: stock.decimals, icon: stock.icon }} nav={quote?.nav ?? null} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  tint: { position: 'absolute', top: 0, left: 0, right: 0, height: 420 },
  loading: { marginTop: 80, alignItems: 'center', gap: 8 },
  loadingTitle: { marginTop: 6, fontFamily: fonts.bold, fontSize: 16, color: colors.fg },
  loadingSub: { fontFamily: fonts.medium, fontSize: 14, color: colors.mute },
  center: { marginTop: 80, marginHorizontal: 32, textAlign: 'center', fontFamily: fonts.medium, fontSize: 15, color: colors.mute },
  retry: { marginTop: 14, textAlign: 'center', fontFamily: fonts.bold, fontSize: 15, color: colors.goldSoft },
  star: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.16)',
  },

  hero: { marginHorizontal: 20, marginTop: 14, gap: 6 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 6 },
  name: { fontFamily: fonts.extrabold, fontSize: 20, letterSpacing: tracking(-1.5, 20), color: colors.fg },
  tickerLine: { marginTop: 1, flexDirection: 'row', alignItems: 'center', gap: 5 },
  ticker: { fontFamily: fonts.semibold, fontSize: 13.5, color: colors.mute },
  price: { fontFamily: fonts.extrabold, fontSize: 48, letterSpacing: tracking(-4.5, 48), color: '#FFFFFF' },
  moveRow: { flexDirection: 'row', alignItems: 'center', gap: 5, flexWrap: 'wrap' },
  move: { fontFamily: fonts.bold, fontSize: 16 },
  moveCaption: { marginLeft: 4, fontFamily: fonts.medium, fontSize: 14.5, color: colors.mute },
  headerActions: { flexDirection: 'row', gap: 8 },
  eye: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 32, paddingHorizontal: 12, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.08)' },
  live: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.up },
  liveText: { fontFamily: fonts.semibold, fontSize: 13, color: colors.up },
  holder: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.1)' },
  rank: { width: 16, fontFamily: fonts.bold, fontSize: 14, color: colors.mute },
  holderName: { fontFamily: fonts.bold, fontSize: 15.5, color: colors.fg },
  shareRow: { marginTop: 4, flexDirection: 'row', alignItems: 'center', gap: 7 },
  shareBar: { width: 54, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.1)', overflow: 'hidden' },
  shareFill: { height: 4, borderRadius: 2, backgroundColor: colors.goldSoft },
  premium: { marginTop: 4, fontFamily: fonts.semibold, fontSize: 12.5, color: colors.subtle },
  holderValue: { fontFamily: fonts.extrabold, fontSize: 15.5, color: colors.fg },
  holderTokens: { marginTop: 1, fontFamily: fonts.medium, fontSize: 12, color: colors.mute },
  asOf: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.dim },

  chartBlock: { marginTop: 18 },
  chartEmpty: { height: 260, alignItems: 'center', justifyContent: 'center' },
  rangeRow: { marginHorizontal: 20, marginTop: 4 },
  rangeLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  tune: { overflow: 'hidden', marginTop: 12, height: 34, lineHeight: 34, paddingHorizontal: 16, borderRadius: 17, fontFamily: fonts.bold, fontSize: 14, color: colors.fg, backgroundColor: 'rgba(255,255,255,0.08)' },

  section: { marginHorizontal: 20, marginTop: 34 },
  h2: { fontFamily: fonts.extrabold, fontSize: 23, letterSpacing: tracking(-2.5, 23), color: colors.fg },
  h3: { marginTop: 22, marginBottom: 2, fontFamily: fonts.bold, fontSize: 16, color: colors.fg },
  note: { marginTop: 3, fontFamily: fonts.medium, fontSize: 14, color: colors.mute },
  body: { marginTop: 12, fontFamily: fonts.medium, fontSize: 15, lineHeight: 15 * 1.5, color: colors.body },
  more: { marginTop: 6, fontFamily: fonts.bold, fontSize: 14, color: colors.goldSoft },
  fine: { marginTop: 12, fontFamily: fonts.medium, fontSize: 12, lineHeight: 12 * 1.5, color: colors.dim },

  chips: { flexDirection: 'row', gap: 8, marginTop: 12 },

  statGrid: { marginTop: 12, flexDirection: 'row', flexWrap: 'wrap', rowGap: 10, columnGap: 10 },
  stat: {
    width: '48.4%',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 4,
    borderRadius: 18,
    backgroundColor: colors.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  statHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  statLabel: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.mute },
  statValue: { fontFamily: fonts.extrabold, fontSize: 17, letterSpacing: tracking(-1, 17), color: colors.fg },

  table: { marginTop: 8 },
  row: {
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.1)',
  },
  rowLabel: { fontFamily: fonts.medium, fontSize: 15, color: colors.mute },
  rowValue: { flexShrink: 1, textAlign: 'right', fontFamily: fonts.bold, fontSize: 15, color: colors.fg },
  link: { color: colors.goldSoft },

  bars: { marginTop: 18 },
  growthRow: { marginTop: 16, flexDirection: 'row', gap: 10 },
  growth: { flex: 1, padding: 14, gap: 4, borderRadius: 18, backgroundColor: colors.card },
  growthLabel: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.mute },
  growthValue: { fontFamily: fonts.extrabold, fontSize: 20, letterSpacing: tracking(-1.5, 20) },

  empty: { marginTop: 12, padding: 18, gap: 10, borderRadius: 20, backgroundColor: colors.card },
  emptyText: { fontFamily: fonts.medium, fontSize: 14, color: colors.mute },

  news: { paddingVertical: 14, gap: 5, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.1)' },
  newsMeta: { fontFamily: fonts.semibold, fontSize: 12.5, color: colors.mute },
  newsTitle: { fontFamily: fonts.bold, fontSize: 15.5, lineHeight: 15.5 * 1.35, color: colors.fg },

  sources: { marginHorizontal: 20, marginTop: 30 },
  sourceLinks: { marginTop: 10, flexDirection: 'row', gap: 18 },
  sourceLink: { fontFamily: fonts.bold, fontSize: 13, color: colors.goldSoft },
});
