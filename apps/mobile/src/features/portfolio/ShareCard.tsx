import * as Haptics from 'expo-haptics';
import { useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LogoMark } from '@/components/LogoMark';
import { Person } from '@/features/avatars/Person';
import { dollars, formatShares } from '@/features/home/numbers';
import { paletteFor } from '@/features/home/TickerBadge';
import { CardBackground } from '@/features/share/background';
import { ShareFrame } from '@/features/share/ShareFrame';
import type { ViewHandle } from '@/lib/snapshot';
import { useQuery } from '@/lib/cache';
import { queries } from '@/lib/queries';
import { fonts, tracking } from '@/theme';

const PAGES = ['Bio', 'Holdings'] as const;

export function ShareCard() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { handle } = useLocalSearchParams<{ handle: string }>();
  const data = useQuery(queries.portfolio(String(handle))).data ?? null;
  const [page, setPage] = useState(0);
  const pager = useRef<ScrollViewInstance>(null);
  const cards = useRef<(ViewHandle | null)[]>([]);
  const cardWidth = Math.min(width - 56, 380);
  const gap = 16;

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) =>
    setPage(Math.round(e.nativeEvent.contentOffset.x / (cardWidth + gap)));

  const goPage = (i: number) => {
    Haptics.selectionAsync();
    pager.current?.scrollTo({ x: i * (cardWidth + gap), animated: true });
    setPage(i);
  };

  const holdings = data?.holdings ?? [];
  const day = data?.performance?.dayChangePct ?? null;
  const squads = holdings.reduce((n, h) => n + h.squads, 0);

  return (
    <ShareFrame
      capture={() => cards.current[page] ?? null}
      message={`@${handle} on Stokd: ${data ? dollars(data.invested) : ''} in tokenized stocks across ${squads} ${squads === 1 ? 'squad' : 'squads'}.`}
      footer={
        <View style={styles.tabs}>
          {PAGES.map((name, i) => (
            <Text
              key={name}
              accessibilityRole="button"
              onPress={() => goPage(i)}
              style={[styles.tab, page === i ? styles.tabOn : styles.tabOff]}
            >
              {name}
            </Text>
          ))}
        </View>
      }
    >
      <ScrollView
        ref={pager}
        horizontal
        pagingEnabled={false}
        snapToInterval={cardWidth + gap}
        decelerationRate="fast"
        showsHorizontalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
        style={styles.pager}
        contentContainerStyle={{ paddingHorizontal: (width - cardWidth) / 2, gap }}
      >
        {/* Bio */}
        <View ref={(v) => { cards.current[0] = v; }} collapsable={false} style={[styles.card, { width: cardWidth }]}>
          <CardBackground />
          <View style={styles.brand}>
            <LogoMark size={26} />
            <Text style={styles.brandText}>stokd</Text>
          </View>
          <View style={styles.center}>
            <Person avatar={data?.user.avatar} size={104} />
            <View style={styles.handlePill}>
              <Text style={styles.handleText}>@{handle}</Text>
            </View>
            <Text style={styles.big}>{data ? dollars(data.invested) : '$0.00'}</Text>
            <Text style={styles.bigLabel}>invested in tokenized stocks</Text>
            <View style={styles.statRow}>
              <View style={styles.stat}>
                <Text style={styles.statValue}>{squads}</Text>
                <Text style={styles.statLabel}>SQUADS</Text>
              </View>
              <View style={styles.divider} />
              <View style={styles.stat}>
                <Text style={styles.statValue}>{holdings.length}</Text>
                <Text style={styles.statLabel}>STOCKS</Text>
              </View>
              <View style={styles.divider} />
              <View style={styles.stat}>
                <Text style={[styles.statValue, day !== null && { color: day >= 0 ? '#6EE7B7' : '#FF8A80' }]}>
                  {day === null ? '—' : `${day >= 0 ? '+' : '−'}${Math.abs(day).toFixed(1)}%`}
                </Text>
                <Text style={styles.statLabel}>LAST 24H</Text>
              </View>
            </View>
          </View>
        </View>

        {/* Holdings */}
        <View ref={(v) => { cards.current[1] = v; }} collapsable={false} style={[styles.card, { width: cardWidth }]}>
          <CardBackground />
          <View style={styles.brand}>
            <LogoMark size={26} />
            <Text style={styles.brandText}>@{handle}</Text>
          </View>
          <Text style={styles.cardTitle}>Holdings</Text>
          <View style={styles.holdList}>
            {holdings.slice(0, 5).map((h) => {
              const ticker = (h.symbol ?? '?').replace(/c$/, '');
              const p = paletteFor(ticker);
              const share = data && BigInt(data.invested) > 0n ? Number((BigInt(h.invested) * 100n) / BigInt(data.invested)) : 0;
              return (
                <View key={h.stock} style={styles.holdRow}>
                  <View style={styles.holdTop}>
                    <View style={[styles.holdDot, { backgroundColor: p.from }]} />
                    <Text style={styles.holdSymbol}>{h.symbol}</Text>
                    <Text style={styles.holdShares}>{formatShares(h.shares, h.decimals)}</Text>
                    <Text style={styles.holdPct}>{share}%</Text>
                  </View>
                  <View style={styles.holdTrack}>
                    <View style={{ width: `${Math.max(share, 4)}%`, height: 6, borderRadius: 3, backgroundColor: p.from }} />
                  </View>
                </View>
              );
            })}
            {data && holdings.length === 0 && <Text style={styles.noHold}>Nothing held yet.</Text>}
          </View>
        </View>
      </ScrollView>
    </ShareFrame>
  );
}

const styles = StyleSheet.create({
  pager: { flexGrow: 0, marginTop: 22 },
  card: {
    height: 470,
    padding: 22,
    borderRadius: 34,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    overflow: 'hidden',
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  brandText: { fontFamily: fonts.extrabold, fontSize: 16, letterSpacing: tracking(-2, 16), color: 'rgba(255,255,255,0.9)' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4 },
  handlePill: {
    marginTop: -14,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.25)',
    transform: [{ rotate: '-3deg' }],
  },
  handleText: { fontFamily: fonts.bold, fontSize: 16, color: '#FFFFFF' },
  big: { marginTop: 18, fontFamily: fonts.extrabold, fontSize: 50, letterSpacing: tracking(-5, 50), color: '#FFFFFF' },
  bigLabel: { fontFamily: fonts.medium, fontSize: 14, color: 'rgba(255,255,255,0.72)' },
  statRow: { marginTop: 24, flexDirection: 'row', alignItems: 'center', gap: 20 },
  stat: { alignItems: 'center', gap: 3 },
  statValue: { fontFamily: fonts.extrabold, fontSize: 24, color: '#FFFFFF' },
  statLabel: { fontFamily: fonts.semibold, fontSize: 11.5, letterSpacing: 1, color: 'rgba(255,255,255,0.65)' },
  divider: { width: 1, height: 34, backgroundColor: 'rgba(255,255,255,0.25)' },
  cardTitle: { marginTop: 26, fontFamily: fonts.extrabold, fontSize: 30, letterSpacing: tracking(-3.5, 30), color: '#FFFFFF' },
  holdList: { marginTop: 18, gap: 16 },
  holdRow: { gap: 8 },
  holdTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  holdDot: { width: 10, height: 10, borderRadius: 5 },
  holdSymbol: { flex: 1, fontFamily: fonts.extrabold, fontSize: 17, color: '#FFFFFF' },
  holdShares: { fontFamily: fonts.semibold, fontSize: 14, color: 'rgba(255,255,255,0.75)' },
  holdPct: { width: 44, textAlign: 'right', fontFamily: fonts.bold, fontSize: 15, color: '#FFFFFF' },
  holdTrack: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.14)' },
  noHold: { fontFamily: fonts.medium, fontSize: 15, color: 'rgba(255,255,255,0.7)' },
  tabs: { marginTop: 22, flexDirection: 'row', justifyContent: 'center', gap: 34 },
  tab: { fontFamily: fonts.bold, fontSize: 16 },
  tabOn: { color: '#FFFFFF' },
  tabOff: { color: 'rgba(255,255,255,0.45)' },
});
