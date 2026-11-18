import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Line, Path } from 'react-native-svg';

import { Icon, type IconName } from '@/components/Icon';
import { Person } from '@/features/avatars/Person';
import { TickerBadge } from '@/features/home/TickerBadge';
import type { HistoryRange } from '@/lib/api';
import { useQuery } from '@/lib/cache';
import { localMoney } from '@/lib/currency';
import { intlTag, t as tr, useT, type Key } from '@/lib/i18n';
import { queries } from '@/lib/queries';
import { copyViewImage, shareView, type ViewHandle } from '@/lib/snapshot';
import { fonts, tracking } from '@/theme';
import { useNow } from '@/lib/useNow';

/** Frame colours. Solid, one per swatch. */
const FRAMES = ['#5B4BFF', '#1FA36B', '#E0527A', '#2F7BEA', '#E08A2A', '#3A3A3F'];
const PANEL = '#0B0A0E';
const UP = '#3DDC84';
const DOWN = '#FF5A5F';
const SITE = 'stokdapp.xyz';

/** `label` is a translation key. */
const RANGES: { key: Exclude<HistoryRange, 'all'>; label: Key }[] = [
  { key: '24h', label: 'portfolio.range.24h' },
  { key: '7d', label: 'portfolio.range.7d' },
  { key: '30d', label: 'portfolio.range.30d' },
];

const MASK = '••••';
const short = (n: number) => (Math.abs(n) >= 1000 ? localMoney(Math.round(n)).replace(/\.00$/, '') : localMoney(n));

/** The portfolio share screen: a framed card (portfolio chart or top holdings), its options, and share actions. */
export function ShareCard() {
  const t = useT();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { handle } = useLocalSearchParams<{ handle: string }>();
  const h = String(handle);
  const data = useQuery(queries.portfolio(h)).data ?? null;
  const [page, setPage] = useState<0 | 1>(0);
  const [range, setRange] = useState<(typeof RANGES)[number]['key']>('24h');
  const [unit, setUnit] = useState<'$' | '%'>('$');
  const [hide, setHide] = useState(false);
  const [frame, setFrame] = useState(0);
  const [busy, setBusy] = useState<null | 'share' | 'image'>(null);
  const [copied, setCopied] = useState<null | 'link' | 'image'>(null);
  const card = useRef<ViewHandle | null>(null);
  const points = useQuery(queries.portfolioHistory(h, range)).data ?? null;

  const accent = FRAMES[frame]!;
  const cardWidth = Math.min(width - 32, 400);
  const link = `https://www.${SITE}/u/${h}`;

  const value = data?.performance ? Number(data.performance.value) / 1e6 : data ? Number(data.invested) / 1e6 : 0;
  const series = useMemo(() => (points ?? []).map((p) => p.value), [points]);
  const first = series[0];
  const last = series[series.length - 1];
  const change = first !== undefined && last !== undefined ? last - first : 0;
  const changePct = first ? (change / first) * 100 : 0;
  const up = change >= 0;

  const flash = (what: 'link' | 'image') => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setCopied(what);
    setTimeout(() => setCopied(null), 1500);
  };

  const share = async () => {
    if (busy) return;
    setBusy('share');
    try {
      await shareView(card.current, tr('portfolio.shareCard.message', { link }));
    } catch (err) {
      Alert.alert(tr('portfolio.shareCard.shareFail'), err instanceof Error ? err.message : tr('portfolio.shareCard.tryAgain'));
    } finally {
      setBusy(null);
    }
  };

  const copyLink = async () => {
    await Clipboard.setStringAsync(link);
    flash('link');
  };

  const copyImage = async () => {
    if (busy) return;
    setBusy('image');
    try {
      if (await copyViewImage(card.current)) flash('image');
      else Alert.alert(tr('portfolio.shareCard.update'), tr('portfolio.shareCard.updateBody'));
    } catch (err) {
      Alert.alert(tr('portfolio.shareCard.copyFail'), err instanceof Error ? err.message : tr('portfolio.shareCard.tryAgain'));
    } finally {
      setBusy(null);
    }
  };

  const holdings = [...(data?.holdings ?? [])].sort((a, b) => Number(BigInt(b.invested) - BigInt(a.invested))).slice(0, 5);
  const invested = data ? Number(data.invested) : 0;

  return (
    <View style={[styles.root, { paddingTop: insets.top + 6 }]}>
      <View style={styles.top}>
        <View style={styles.tabs}>
          {(['portfolio.shareCard.portfolio', 'portfolio.shareCard.top'] as const).map((k, i) => (
            <Text
              key={k}
              accessibilityRole="button"
              onPress={() => {
                Haptics.selectionAsync();
                setPage(i as 0 | 1);
              }}
              style={[styles.tab, page === i ? styles.tabOn : styles.tabOff]}
            >
              {t(k)}
            </Text>
          ))}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={t('common.close')} hitSlop={12} onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))}>
          <Icon name="close" size={24} color="rgba(255,255,255,0.7)" strokeWidth={2} />
        </Pressable>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ alignItems: 'center', paddingBottom: insets.bottom + 24 }}>
        {/* The picture that gets shared */}
        <View ref={card} collapsable={false} style={[styles.frame, { width: cardWidth, backgroundColor: accent }]}>
          <View style={styles.panel}>
            <View style={styles.who}>
              <Person avatar={data?.user.avatar} size={52} />
              <View style={{ flex: 1, gap: 6 }}>
                <Text style={styles.handle} numberOfLines={1}>@{h}</Text>
                <View style={[styles.badge, { backgroundColor: `${accent}33` }]}>
                  <Text style={[styles.badgeText, { color: accent === '#3A3A3F' ? '#C9C7CF' : accent }]}>{page === 0 ? t('portfolio.shareCard.portfolio') : t('portfolio.shareCard.top')}</Text>
                </View>
              </View>
            </View>

            {page === 0 ? (
              <>
                <Text style={styles.value}>{hide ? MASK : short(value)}</Text>
                <View style={styles.changeRow}>
                  <Text style={[styles.change, { color: up ? UP : DOWN }]}>
                    {series.length < 2
                      ? '—'
                      : unit === '%'
                        ? `${up ? '+' : '−'}${Math.abs(changePct).toFixed(2)}%`
                        : hide
                          ? MASK
                          : `${up ? '+' : '−'}${short(Math.abs(change))}`}
                  </Text>
                  <Text style={styles.changeLabel}>{t(RANGES.find((r) => r.key === range)!.label)}</Text>
                </View>
                <Chart series={series} width={cardWidth - 12} up={up} hide={hide} range={range} />
              </>
            ) : (
              <View style={styles.holdList}>
                {holdings.map((x, i) => {
                  const ticker = (x.symbol ?? t('home.stockFallback')).replace(/c$/, '');
                  const pct = invested > 0 ? (Number(x.invested) / invested) * 100 : 0;
                  return (
                    <View key={x.stock} style={styles.hold}>
                      <Text style={styles.rank}>{i + 1}</Text>
                      <TickerBadge ticker={ticker} size={38} />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.holdTicker}>{ticker}</Text>
                        <View style={styles.holdTrack}>
                          <View style={{ width: `${Math.max(pct, 3)}%`, height: 4, borderRadius: 2, backgroundColor: accent === '#3A3A3F' ? '#C9C7CF' : accent }} />
                        </View>
                      </View>
                      <Text style={styles.holdPct}>{unit === '%' || hide ? `${pct.toFixed(0)}%` : short(Number(x.invested) / 1e6)}</Text>
                    </View>
                  );
                })}
                {data && holdings.length === 0 && <Text style={styles.empty}>{t('portfolio.empty')}</Text>}
              </View>
            )}
          </View>

          <View style={styles.band}>
            <View style={styles.brand}>
              <Bars />
              <Text style={styles.brandText}>stokd</Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={styles.bandSmall}>{t('portfolio.shareCard.tagline')}</Text>
              <Text style={styles.bandBig}>{SITE}/u/{h}</Text>
            </View>
          </View>
        </View>

        {/* Options */}
        <View style={styles.options}>
          {page === 0 && (
            <Segment items={RANGES.map((r) => ({ key: r.key, label: t(r.label) }))} value={range} onChange={setRange} />
          )}
          <Segment items={[{ key: '$', label: '$' }, { key: '%', label: '%' }]} value={unit} onChange={setUnit} />
          <Pressable accessibilityRole="button" onPress={() => setHide((v) => !v)} style={styles.toggle}>
            <Icon name={hide ? 'eyeOff' : 'eye'} size={17} color="rgba(255,255,255,0.75)" strokeWidth={1.9} />
            <Text style={styles.toggleText}>{hide ? t('portfolio.shareCard.hidden') : t('portfolio.shareCard.amounts')}</Text>
          </Pressable>
        </View>

        <View style={styles.swatches}>
          {FRAMES.map((c, i) => (
            <Pressable
              key={c}
              accessibilityRole="button"
              accessibilityLabel={t('portfolio.shareCard.frame', { n: i + 1 })}
              onPress={() => {
                Haptics.selectionAsync();
                setFrame(i);
              }}
              style={[styles.swatch, i === frame && styles.swatchOn]}
            >
              <View style={[styles.swatchFill, { backgroundColor: c }]} />
            </Pressable>
          ))}
        </View>

        <View style={styles.actions}>
          <Action icon="share" label={busy === 'share' ? t('portfolio.shareCard.sharing') : t('portfolio.shareCard.share')} onPress={share} />
          <Action icon={copied === 'link' ? 'check' : 'link'} label={copied === 'link' ? t('portfolio.shareCard.copied') : t('portfolio.shareCard.copyLink')} onPress={copyLink} />
          <Action icon={copied === 'image' ? 'check' : 'copy'} label={copied === 'image' ? t('portfolio.shareCard.copied') : t('portfolio.shareCard.copyImage')} onPress={copyImage} />
        </View>
      </ScrollView>
    </View>
  );
}

function Chart({ series, width, up, hide, range }: { series: number[]; width: number; up: boolean; hide: boolean; range: string }) {
  const H = 170;
  const LABEL = 46;
  const w = width - 36 - LABEL;
  const tone = up ? UP : DOWN;
  const now = useNow();
  const span = range === '24h' ? 864e5 : range === '7d' ? 7 * 864e5 : 30 * 864e5;
  const fmt = (t: number) =>
    new Date(t).toLocaleString(intlTag(), range === '24h' ? { month: 'short', day: 'numeric', hour: 'numeric' } : { month: 'short', day: 'numeric' });

  if (series.length < 2) {
    return (
      <View style={{ height: H + 26, justifyContent: 'center' }}>
        <Svg width={w} height={H}>
          <Line x1={0} y1={H / 2} x2={w} y2={H / 2} stroke={tone} strokeWidth={2.5} strokeLinecap="round" />
        </Svg>
      </View>
    );
  }
  const min = Math.min(...series);
  const max = Math.max(...series);
  const r = max - min || 1;
  const pts = series.map((v, i) => [(i / (series.length - 1)) * w, 6 + (1 - (v - min) / r) * (H - 12)] as const);
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  return (
    <View style={{ marginTop: 18 }}>
      <View style={{ flexDirection: 'row' }}>
        <Svg width={w} height={H}>
          <Path d={`${line} L${w} ${H} L0 ${H} Z`} fill={tone} fillOpacity={0.07} />
          <Path d={line} stroke={tone} strokeWidth={2.5} fill="none" strokeLinejoin="round" strokeLinecap="round" />
        </Svg>
        <View style={{ width: LABEL, height: H, justifyContent: 'space-between', alignItems: 'flex-end' }}>
          <Text style={styles.axis}>{hide ? MASK : short(max)}</Text>
          <Text style={styles.axis}>{hide ? MASK : short(min)}</Text>
        </View>
      </View>
      <View style={[styles.dates, { width: w }]}>
        {[now - span, now - span / 2, now].map((t) => (
          <Text key={t} style={styles.axis}>{fmt(t)}</Text>
        ))}
      </View>
    </View>
  );
}

/** The Stokd mark in white, for the card's band. */
function Bars() {
  return (
    <View style={styles.bars}>
      {[0.45, 0.72, 1].map((hgt, i) => (
        <View key={i} style={{ width: 6, height: 22 * hgt, borderRadius: 3, backgroundColor: '#FFFFFF' }} />
      ))}
    </View>
  );
}

function Segment<K extends string>({ items, value, onChange }: { items: { key: K; label: string }[]; value: K; onChange: (k: K) => void }) {
  return (
    <View style={styles.seg}>
      {items.map((it) => (
        <Pressable
          key={it.key}
          accessibilityRole="button"
          onPress={() => {
            Haptics.selectionAsync();
            onChange(it.key);
          }}
          style={[styles.segItem, value === it.key && styles.segOn]}
        >
          <Text style={[styles.segText, value === it.key && { color: '#FFFFFF' }]}>{it.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function Action({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.action, pressed && { opacity: 0.7 }]}>
      <View style={styles.actionDisc}>
        <Icon name={icon} size={22} color="#FFFFFF" strokeWidth={2} />
      </View>
      <Text style={styles.actionText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#07070B' },
  top: { paddingHorizontal: 20, height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  tabs: { flexDirection: 'row', gap: 22 },
  tab: { fontFamily: fonts.bold, fontSize: 21, letterSpacing: tracking(-1.5, 21) },
  tabOn: { color: '#FFFFFF' },
  tabOff: { color: 'rgba(255,255,255,0.35)' },

  frame: { marginTop: 18, borderRadius: 28, padding: 6, paddingBottom: 0, overflow: 'hidden' },
  panel: { backgroundColor: PANEL, borderRadius: 23, padding: 18, paddingBottom: 14, minHeight: 380 },
  who: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  handle: { fontFamily: fonts.bold, fontSize: 21, letterSpacing: tracking(-1, 21), color: '#FFFFFF' },
  badge: { alignSelf: 'flex-start', paddingHorizontal: 9, paddingVertical: 4, borderRadius: 7 },
  badgeText: { fontFamily: fonts.bold, fontSize: 13 },
  value: { marginTop: 22, fontFamily: fonts.extrabold, fontSize: 46, letterSpacing: tracking(-4, 46), color: '#FFFFFF' },
  changeRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  change: { fontFamily: fonts.bold, fontSize: 20 },
  changeLabel: { fontFamily: fonts.semibold, fontSize: 15, color: 'rgba(255,255,255,0.45)' },
  axis: { fontFamily: fonts.medium, fontSize: 11.5, color: 'rgba(255,255,255,0.45)' },
  dates: { marginTop: 10, flexDirection: 'row', justifyContent: 'space-between' },

  holdList: { marginTop: 22, gap: 16 },
  hold: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rank: { width: 14, fontFamily: fonts.bold, fontSize: 14, color: 'rgba(255,255,255,0.4)' },
  holdTicker: { fontFamily: fonts.bold, fontSize: 16, color: '#FFFFFF' },
  holdTrack: { marginTop: 7, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.1)' },
  holdPct: { minWidth: 56, textAlign: 'right', fontFamily: fonts.bold, fontSize: 15, color: '#FFFFFF' },
  empty: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 21, color: 'rgba(255,255,255,0.6)' },

  band: { height: 78, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 3, height: 22 },
  brandText: { fontFamily: fonts.extrabold, fontSize: 30, letterSpacing: tracking(-3, 30), color: '#FFFFFF' },
  bandSmall: { fontFamily: fonts.semibold, fontSize: 12.5, color: 'rgba(255,255,255,0.72)' },
  bandBig: { fontFamily: fonts.extrabold, fontSize: 15, color: '#FFFFFF' },

  options: { marginTop: 22, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10, paddingHorizontal: 16 },
  seg: { flexDirection: 'row', padding: 4, borderRadius: 22, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  segItem: { minWidth: 44, height: 36, paddingHorizontal: 12, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  segOn: { backgroundColor: 'rgba(255,255,255,0.12)' },
  segText: { fontFamily: fonts.bold, fontSize: 15, color: 'rgba(255,255,255,0.45)' },
  toggle: { height: 46, paddingHorizontal: 16, borderRadius: 23, flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  toggleText: { fontFamily: fonts.bold, fontSize: 15, color: '#FFFFFF' },

  swatches: { marginTop: 16, flexDirection: 'row', gap: 10 },
  swatch: { width: 34, height: 34, borderRadius: 17, borderWidth: 2, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  swatchOn: { borderColor: '#FFFFFF' },
  swatchFill: { width: 24, height: 24, borderRadius: 12 },

  actions: { marginTop: 24, flexDirection: 'row', gap: 26 },
  action: { alignItems: 'center', gap: 10, minWidth: 84 },
  actionDisc: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.09)' },
  actionText: { fontFamily: fonts.bold, fontSize: 15, color: '#FFFFFF' },
});
