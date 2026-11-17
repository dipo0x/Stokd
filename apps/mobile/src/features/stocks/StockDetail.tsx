import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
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
import { fetchAlerts, type ChartRange, type PriceAlert } from '@/lib/api';
import { useQuery } from '@/lib/cache';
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
import { RangeBar } from './detail/RangeBar';
import { LiveTrades } from './detail/LiveTrades';
import { useLive } from './detail/useLive';
import { QuarterBars } from './detail/QuarterBars';
import { TradeBar, TRADE_BAR_HEIGHT } from './trade/TradeBar';

type Range = ChartRange | 'LIVE';
const RANGES: { id: Range; label: string; caption: string }[] = [
  { id: 'LIVE', label: 'Live', caption: 'live on Base' },
  { id: '1D', label: '1D', caption: 'past day' },
  { id: '1W', label: '1W', caption: 'past week' },
  { id: '1M', label: '1M', caption: 'past month' },
  { id: 'ALL', label: 'All', caption: 'since listing' },
];

type Metric = 'revenue' | 'netIncome' | 'eps';
const METRICS: { id: Metric; label: string }[] = [
  { id: 'revenue', label: 'Revenue' },
  { id: 'netIncome', label: 'Net income' },
  { id: 'eps', label: 'EPS' },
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
    <View style={styles.chips}>
      {items.map((it) => (
        <Text
          key={it.id}
          accessibilityRole="button"
          accessibilityState={{ selected: value === it.id }}
          onPress={() => {
            Haptics.selectionAsync();
            onChange(it.id);
          }}
          style={[styles.chip, value === it.id ? styles.chipOn : styles.chipOff]}
        >
          {it.label}
        </Text>
      ))}
    </View>
  );
}

export function StockDetail() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { address } = useLocalSearchParams<{ address: string }>();
  const addr = String(address).toLowerCase();

  const detailQuery = useQuery(queries.stockDetail(addr));
  const detail = detailQuery.data ?? null;
  const error = !!detailQuery.error;
  const squadsQuery = useQuery(queries.stockSquads(addr));
  const squads = squadsQuery.data ?? (squadsQuery.error ? [] : null);
  const [refreshing, setRefreshing] = useState(false);
  const [range, setRange] = useState<Range>('1D');
  const pickedRange = useRef(false);
  // Where this token trades on Base. Tradable stocks get a Live range that moves with the pool.
  const dexMarket = useQuery(queries.stockMarket(addr)).data;
  const tradable = !!dexMarket;
  useEffect(() => {
    if (tradable && !pickedRange.current) setRange('LIVE');
  }, [tradable]);
  // The day chart comes with the page; other ranges load the first time they're picked (or were preloaded).
  const rangeQuery = useQuery(range !== '1D' && range !== 'LIVE' && detail?.quote?.hasFeed ? queries.stockChart(addr, range) : null);
  const [scrub, setScrub] = useState<number | null>(null);
  const [touching, setTouching] = useState(false);
  const live = useLive(addr, tradable && range === 'LIVE', touching || scrub != null);
  // Live only takes over the chart once it has real data; until then (or if it can't load) the day chart shows.
  const liveOk = range === 'LIVE' && !!live.points && live.points.length > 1;
  const [settings, setSettings] = useState<ChartSettings>(DEFAULT_SETTINGS);
  const [full, setFull] = useState(false);
  const [sheet, setSheet] = useState(false);
  const navigation = useNavigation();
  const watching = useWatching(addr);
  const holdersQuery = useQuery(queries.stockHolders(addr));
  const boostsQuery = useQuery(queries.boosts(addr));
  const holders = holdersQuery.data ?? null;
  const [alerts, setAlerts] = useState<PriceAlert[]>([]);
  const [alertSheet, setAlertSheet] = useState(false);
  const loadAlerts = () => fetchAlerts(addr).then(setAlerts).catch(() => {});
  useEffect(() => {
    loadAlerts();
    const t = setInterval(loadAlerts, 30_000);
    return () => clearInterval(t);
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
        ? detail ? { points: detail.chart.points, summary: detail.quote?.day ?? null } : undefined
        : rangeQuery.data;
  const points = chart?.points ?? null;
  const market = useMemo(() => marketStatus(), []);

  const header = (
    <ScreenHeader
      title={detail ? tickerOfStock(detail.stock) : 'Stock'}
      right={
        detail && (
          <View style={styles.headerActions}>
            {detail.quote?.hasFeed && (
              <GlassIconButton icon="bell" accessibilityLabel="Price alerts" onPress={() => setAlertSheet(true)} color={waiting ? '#FFC857' : colors.fg} />
            )}
            <GlassIconButton
              icon="star"
              accessibilityLabel={watched ? 'Remove from watchlist' : 'Add to watchlist'}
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
        <Text style={styles.center}>{error ? 'Couldn’t load this stock.' : 'Gathering prices, filings and news…'}</Text>
        {error && (
          <Text accessibilityRole="button" onPress={load} style={styles.retry}>
            Try again
          </Text>
        )}
      </View>
    );
  }

  const { stock, quote, stats, token, company, fundamentals: f, news } = detail;
  const ticker = tickerOfStock(stock);
  const p = paletteFor(ticker);

  // Headline numbers follow the finger on the chart, otherwise the latest NAV and the range's move.
  const active = scrub != null && points ? points[scrub] : null;
  const shownPrice = active?.v ?? (liveOk ? live.price : null) ?? quote?.nav ?? null;

  const rangeItems = RANGES.filter((r) => r.id !== 'LIVE' || tradable).map((r) => ({ id: r.id, label: r.label, live: r.id === 'LIVE' }));
  const pickRange = (r: Range) => {
    pickedRange.current = true;
    setScrub(null);
    setRange(r);
  };
  const rangeSummary = chart?.summary ?? null;
  const move = active && points ? active.v - points[0]!.v : rangeSummary?.change ?? null;
  const movePct = active && points ? ((active.v - points[0]!.v) / points[0]!.v) * 100 : rangeSummary?.changePct ?? null;
  const caption = range === 'LIVE' && !liveOk ? 'past day' : RANGES.find((r) => r.id === range)!.caption;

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
        contentContainerStyle={{ paddingBottom: insets.bottom + TRADE_BAR_HEIGHT + 24 }}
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
              <Text style={styles.ticker}>{stock.symbol}</Text>
            </View>
            {watching != null && watching > 0 && (
              <View style={styles.eye}>
                <Icon name="eye" size={16} color={colors.up} strokeWidth={2} />
                <Text style={styles.liveText}>{watching}</Text>
              </View>
            )}
          </View>

          <Text style={[styles.price, !active && liveOk && live.tick && { color: live.tick === 'up' ? colors.up : colors.down }]}>{usd(shownPrice)}</Text>
          {quote ? (
            <View style={styles.moveRow}>
              {movePct != null && <Icon name={movePct >= 0 ? 'arrowUp' : 'arrowDown'} size={16} color={tone(movePct)} strokeWidth={2.6} />}
              <Text style={[styles.move, { color: tone(movePct) }]}>
                {signedUsd(move)} ({signedPct(movePct)})
              </Text>
              <Text style={styles.moveCaption}>{active ? marketTime(active.t) : caption}</Text>
            </View>
          ) : (
            <Text style={styles.moveCaption}>No live price for this stock yet. Coinbase hasn’t published a NAV feed for it.</Text>
          )}
          {quote?.updatedAt && !active && (
            <Text style={styles.asOf}>
              {liveOk ? 'Live price from the Base pool, updating every few seconds. ' : ''}NAV as of {marketTime(Date.parse(quote.updatedAt) / 1000)} ET · {market.open ? 'US market open' : 'US market closed'}
            </Text>
          )}
        </View>

        {(quote?.hasFeed || tradable) && (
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
                <Text style={styles.note}>{chart ? 'Not enough history for this range yet.' : 'Loading chart…'}</Text>
              </View>
            )}
            <View style={styles.rangeRow}>
              <RangeBar
                items={rangeItems}
                value={range}
                onChange={pickRange}
                tools={[
                  { icon: 'expand', label: 'Full screen chart', onPress: () => setFull(true) },
                  { icon: 'bell', label: 'Price alerts', onPress: () => setAlertSheet(true), color: waiting ? '#FFC857' : undefined },
                  {
                    icon: 'candles',
                    label: settings.type === 'candles' ? 'Show line chart' : 'Show candles',
                    on: settings.type === 'candles',
                    onPress: () => changeSettings({ ...settings, type: settings.type === 'candles' ? 'area' : 'candles' }),
                  },
                  { icon: 'sliders', label: 'Chart settings', onPress: () => setSheet(true) },
                ]}
              />
            </View>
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
        <ChartSettingsSheet visible={sheet} settings={settings} onChange={changeSettings} onClose={() => setSheet(false)} />

        <BoostCard pools={boostsQuery.data?.pools ?? []} ticker={ticker} />

        {/* ---------------------------------------------------------- key stats */}
        <Section title="Key stats">
          <View style={styles.statGrid}>
            {([
              ['clock', 'Prev close', usd(quote?.previous)],
              ['span', 'Day', quote?.day ? `${usd(quote.day.low)} – ${usd(quote.day.high)}` : '—'],
              ['chart', 'Since listing', quote?.sinceListing ? `${usd(quote.sinceListing.low)} – ${usd(quote.sinceListing.high)}` : '—'],
              ['coins', 'Mkt cap', bigUsd(stats.marketCap)],
              ['pie', 'P/E', ratio(stats.peRatio)],
              ['percent', 'Yield', stats.dividendYield != null ? `${stats.dividendYield.toFixed(2)}%` : '—'],
              ['dollar', 'EPS', usd(f?.ttm.eps)],
              ['receipt', 'Revenue', bigUsd(f?.ttm.revenue)],
              ['arrowUp', 'Net income', bigUsd(f?.ttm.netIncome)],
              ['layers', 'Shares', bigNumber(f?.sharesOutstanding?.value)],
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
          {quote && (
            <Text style={styles.fine}>
              Price is the token’s NAV from Chainlink, not a live trading price. Ratios use the share price (NAV ÷ multiplier).
            </Text>
          )}
        </Section>

        {tradable && (
          <Section title="Live trades">
            <LiveTrades address={addr} />
          </Section>
        )}

        {/* ---------------------------------------------------------- about */}
        {company && (
          <Section title="About">
            {company.summary && (
              <Text style={styles.body} numberOfLines={aboutOpen ? undefined : 4} onPress={() => setAboutOpen((o) => !o)}>
                {company.summary}
              </Text>
            )}
            {company.summary && (
              <Text style={styles.more} onPress={() => setAboutOpen((o) => !o)}>
                {aboutOpen ? 'Show less' : 'Read more'}
              </Text>
            )}
            <View style={styles.table}>
              {company.ceo && <Row label="CEO" value={company.ceo} />}
              {company.founded && <Row label="Founded" value={longDate(company.founded)} />}
              {company.headquarters && <Row label="Headquarters" value={company.headquarters} />}
              {company.employees != null && <Row label="Employees" value={company.employees.toLocaleString('en-US')} />}
              {company.industry && <Row label="Industry" value={company.industry.replace(/^./, (c) => c.toUpperCase())} />}
              {company.website && <Row label="Website" value={company.website.replace(/^https?:\/\/(www\.)?|\/$/g, '')} onPress={() => open(company.website)} />}
              {company.wikipediaUrl && <Row label="More" value="Wikipedia" onPress={() => open(company.wikipediaUrl)} />}
            </View>
          </Section>
        )}

        {/* ---------------------------------------------------------- financials */}
        {f && f.quarters.length > 0 && (
          <Section title="Financials" note="Quarterly, from SEC filings">
            <Chips items={METRICS} value={metric} onChange={setMetric} />
            <View style={styles.bars}>
              <QuarterBars data={metricData} format={metricFormat} color={metric === 'eps' ? '#7CC4FF' : metric === 'revenue' ? p.from : colors.up} />
            </View>
            <View style={styles.growthRow}>
              <View style={styles.growth}>
                <Text style={styles.growthLabel}>Revenue vs last year</Text>
                <Text style={[styles.growthValue, { color: tone(f.growth.revenue) }]}>{signedPct(f.growth.revenue, 1)}</Text>
              </View>
              <View style={styles.growth}>
                <Text style={styles.growthLabel}>Net income vs last year</Text>
                <Text style={[styles.growthValue, { color: tone(f.growth.netIncome) }]}>{signedPct(f.growth.netIncome, 1)}</Text>
              </View>
            </View>

            <Text style={styles.h3}>Last 12 months</Text>
            <View style={styles.table}>
              <Row label="Revenue" value={bigUsd(f.ttm.revenue)} />
              <Row
                label="Gross profit"
                value={`${bigUsd(f.ttm.grossProfit)}${pctOf(f.ttm.grossProfit, f.ttm.revenue) != null ? `  ·  ${pctOf(f.ttm.grossProfit, f.ttm.revenue)!.toFixed(1)}%` : ''}`}
              />
              <Row
                label="Operating income"
                value={`${bigUsd(f.ttm.operatingIncome)}${pctOf(f.ttm.operatingIncome, f.ttm.revenue) != null ? `  ·  ${pctOf(f.ttm.operatingIncome, f.ttm.revenue)!.toFixed(1)}%` : ''}`}
              />
              <Row
                label="Net income"
                color={tone(f.ttm.netIncome)}
                value={`${bigUsd(f.ttm.netIncome)}${pctOf(f.ttm.netIncome, f.ttm.revenue) != null ? `  ·  ${pctOf(f.ttm.netIncome, f.ttm.revenue)!.toFixed(1)}%` : ''}`}
              />
              <Row label="Research & development" value={bigUsd(f.ttm.researchAndDevelopment)} />
              <Row label="Diluted EPS" value={usd(f.ttm.eps)} />
              <Row label="Dividends per share" value={usd(f.ttm.dividendsPerShare)} />
            </View>

            {f.balance && (
              <>
                <Text style={styles.h3}>Balance sheet · {longDate(f.balance.asOf)}</Text>
                <View style={styles.table}>
                  <Row label="Cash" value={bigUsd(f.balance.cash)} />
                  <Row label="Total assets" value={bigUsd(f.balance.assets)} />
                  <Row label="Total liabilities" value={bigUsd(f.balance.liabilities)} />
                  <Row label="Shareholders’ equity" value={bigUsd(f.balance.equity)} />
                </View>
              </>
            )}
          </Section>
        )}

        {/* ---------------------------------------------------------- squads */}
        <Section title={`Buy ${ticker} together`} note="Squads split one purchase. Shares go to each person’s own wallet.">
          <View>
            {squads?.map((s) => (
              <ExploreRow key={s.id} squad={s} onPress={() => router.push({ pathname: '/squad/[id]', params: { id: s.id } })} />
            ))}
            {squads !== null && squads.length === 0 && (
              <View style={styles.empty}>
                <Icon name="users" size={22} color={colors.goldSoft} />
                <Text style={styles.emptyText}>No squads open for {ticker} right now.</Text>
              </View>
            )}
          </View>
        </Section>

        {/* ---------------------------------------------------------- holders */}
        {holders && (
          <Section title="Holders on Stokd" note="Members whose wallet holds this token right now">
            {holders.holders.length === 0 ? (
              <View style={styles.empty}>
                <Icon name="users" size={22} color={colors.goldSoft} />
                <Text style={styles.emptyText}>Nobody on Stokd holds {ticker} yet.</Text>
              </View>
            ) : (
              holders.holders.slice(0, 10).map((h, i) => (
                <Pressable
                  key={h.address}
                  disabled={!h.handle}
                  onPress={() => h.handle && router.push({ pathname: '/u/[handle]', params: { handle: h.handle } })}
                  style={styles.holder}
                >
                  <Text style={styles.rank}>{i + 1}</Text>
                  <Person avatar={h.avatar} size={36} />
                  <Text style={styles.holderName} numberOfLines={1}>
                    @{h.handle}
                  </Text>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={styles.holderValue}>{h.value != null ? bigUsd(h.value) : '—'}</Text>
                    <Text style={styles.holderTokens}>{h.tokens.toLocaleString('en-US', { maximumFractionDigits: 3 })} tokens</Text>
                  </View>
                </Pressable>
              ))
            )}
          </Section>
        )}

        {/* ---------------------------------------------------------- news */}
        {news && news.length > 0 && (
          <Section title="News">
            {news.map((n) => (
              <Pressable key={n.url} onPress={() => open(n.url)} style={({ pressed }) => [styles.news, pressed && { opacity: 0.7 }]}>
                <Text style={styles.newsMeta}>
                  {n.source ?? 'News'} · {ago(n.publishedAt)}
                </Text>
                <Text style={styles.newsTitle} numberOfLines={3}>
                  {n.title}
                </Text>
              </Pressable>
            ))}
          </Section>
        )}

        {/* ---------------------------------------------------------- token */}
        {token && (
          <Section title="Token details">
            <View style={styles.table}>
              <Row label="Tokens in circulation" value={token.totalSupply != null ? token.totalSupply.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '—'} />
              <Row label="Value onchain" value={bigUsd(token.onchainValue)} />
              <Row label="Shares per token" value={token.multiplier.toFixed(6)} />
              <Row label="First minted" value={longDate(token.firstMint)} />
              {token.isin && <Row label="ISIN (stock)" value={token.isin} />}
              {token.adgmIsin && <Row label="ISIN (token)" value={token.adgmIsin} />}
              <Row label="Contract" value={copied ? 'Copied' : `${addr.slice(0, 8)}…${addr.slice(-6)}`} onPress={copyAddress} />
              {token.pausedFeatures.length > 0 && <Row label="Paused" value={token.pausedFeatures.join(', ')} color={colors.down} />}
            </View>
            {token.description && (
              <>
                <Text style={[styles.body, { marginTop: 14 }]} numberOfLines={tokenOpen ? undefined : 3} onPress={() => setTokenOpen((o) => !o)}>
                  {token.description}
                </Text>
                <Text style={styles.more} onPress={() => setTokenOpen((o) => !o)}>
                  {tokenOpen ? 'Show less' : 'Read more'}
                </Text>
              </>
            )}
          </Section>
        )}

        <View style={styles.sources}>
          <Text style={styles.fine}>
            Sources: token data from Coinbase’s Tokenized Stocks API, price from Chainlink on Base, company facts from Wikidata and
            Wikipedia, financials from SEC filings, news from Google News. Not investment advice.
          </Text>
          <View style={styles.sourceLinks}>
            {detail.sources.price && <Text style={styles.sourceLink} onPress={() => open(detail.sources.price)}>Price feed</Text>}
            {detail.sources.financials && <Text style={styles.sourceLink} onPress={() => open(detail.sources.financials)}>SEC filings</Text>}
            <Text style={styles.sourceLink} onPress={() => open(detail.sources.token)}>Token API</Text>
          </View>
        </View>
      </ScrollView>
      <TradeBar stock={{ address: stock.address, symbol: stock.symbol, decimals: stock.decimals, icon: stock.icon }} nav={quote?.nav ?? null} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  tint: { position: 'absolute', top: 0, left: 0, right: 0, height: 420 },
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
  ticker: { marginTop: 1, fontFamily: fonts.semibold, fontSize: 13.5, color: colors.mute },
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
  holderName: { flex: 1, fontFamily: fonts.bold, fontSize: 15.5, color: colors.fg },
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
  chip: { overflow: 'hidden', height: 34, lineHeight: 34, paddingHorizontal: 16, borderRadius: 17, fontFamily: fonts.bold, fontSize: 14 },
  chipOn: { backgroundColor: 'rgba(255,255,255,0.1)', color: '#FFFFFF' },
  chipOff: { backgroundColor: 'transparent', color: colors.mute },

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
