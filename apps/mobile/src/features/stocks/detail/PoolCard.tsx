import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { fetchSwapQuote, type DexMarket, type SwapQuote } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { colors, fonts } from '@/theme';

import { fromUnits, venueName } from '../trade/units';
import { bigUsd, signedPct, usd } from './fmt';

const SIZES = [100, 1_000, 10_000];

type Depth = { quote: SwapQuote } | { error: 'liquidity' | 'unavailable' } | null;

/** What real buys of three sizes would cost right now, refreshed every minute while the page is open. */
function useDepth(address: string, enabled: boolean) {
  const [rows, setRows] = useState<Depth[]>(SIZES.map(() => null));
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const load = () =>
      SIZES.forEach((size, i) =>
        fetchSwapQuote(address, 'buy', String(size * 1_000_000))
          .then((quote) => ({ quote }))
          .catch((e: { status?: number }) => ({ error: e?.status === 422 ? ('liquidity' as const) : ('unavailable' as const) }))
          .then((row) => alive && setRows((prev) => prev.map((r, j) => (j === i ? row : r)))),
      );
    load();
    const timer = setInterval(load, 60_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [address, enabled]);
  return rows;
}

/** The pool the stock trades in on Base, and how the price moves with the size of a buy. Same as the web's pool card. */
export function PoolCard({ address, ticker, decimals, market, nav }: { address: string; ticker: string; decimals: number; market: DexMarket; nav: number | null }) {
  const t = useT();
  const depth = useDepth(address, true);
  const tone = (v: number | null | undefined) => (v == null ? colors.mute : v >= 0 ? colors.up : colors.down);

  return (
    <View>
      <View style={styles.table}>
        <Row label={t('stocks.pool.venue')} value={venueName(market.dex)} />
        <Row label={t('stocks.pool.pair')} value={`${ticker} / USDC  ·  ${market.pair.slice(0, 6)}…${market.pair.slice(-4)}`} />
        <View style={styles.row}>
          <Text style={styles.label}>{t('stocks.pool.price')}</Text>
          <Text style={styles.value}>
            {usd(market.priceUsd)} <Text style={{ color: tone(market.change24hPct) }}>{signedPct(market.change24hPct)}</Text>
          </Text>
        </View>
        <Row label={t('stocks.pool.liquidity')} value={bigUsd(market.liquidityUsd)} />
        <Row label={t('stocks.pool.volume')} value={bigUsd(market.volume24hUsd)} />
      </View>

      <View style={styles.depth}>
        <View style={styles.depthHead}>
          <Text style={[styles.headText, styles.colSize]}>{t('stocks.pool.buySize')}</Text>
          <Text style={[styles.headText, styles.colAvg]}>{t('stocks.pool.avgPrice')}</Text>
          <Text style={[styles.headText, styles.colImpact]}>{t('stocks.pool.impact')}</Text>
        </View>
        {SIZES.map((size, i) => {
          const d = depth[i];
          const out = d && 'quote' in d ? fromUnits(d.quote.amountOut, decimals) : null;
          const avg = out ? size / out : null;
          const impact = d && 'quote' in d && d.quote.priceImpactPct != null ? Math.abs(d.quote.priceImpactPct) : null;
          const vsNav = avg != null && nav ? ((avg - nav) / nav) * 100 : null;
          return (
            <View key={size} style={styles.depthRow}>
              <Text style={[styles.cell, styles.colSize]}>${size.toLocaleString('en-US')}</Text>
              {d == null ? (
                <View style={styles.skel} />
              ) : 'error' in d ? (
                <Text style={styles.none}>{t(d.error === 'liquidity' ? 'stocks.pool.noLiquidity' : 'stocks.pool.unavailable')}</Text>
              ) : (
                <>
                  <View style={styles.colAvg}>
                    <Text style={styles.cell}>{usd(avg)}</Text>
                    {vsNav != null && <Text style={styles.sub}>{signedPct(vsNav, 1)} NAV</Text>}
                  </View>
                  <View style={[styles.colImpact, styles.impactCell]}>
                    <View style={styles.bar}>
                      <View style={[styles.barFill, { width: `${Math.min(100, (impact ?? 0) * 10)}%`, backgroundColor: impact != null && impact > 2 ? colors.down : colors.goldSoft }]} />
                    </View>
                    <Text style={[styles.cell, impact != null && impact > 2 && { color: colors.down }]}>{impact == null ? '—' : `${impact.toFixed(2)}%`}</Text>
                  </View>
                </>
              )}
            </View>
          );
        })}
        <Text style={styles.fine}>{t('stocks.pool.fine')}</Text>
        <Pressable accessibilityRole="link" onPress={() => WebBrowser.openBrowserAsync(`https://dexscreener.com/base/${market.pair}`)} style={styles.link}>
          <Text style={styles.linkText}>DexScreener</Text>
          <Icon name="link" size={13} color={colors.goldSoft} strokeWidth={2} />
        </Pressable>
      </View>
    </View>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

const hairline = { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.1)' };

const styles = StyleSheet.create({
  table: { marginTop: 8 },
  row: { paddingVertical: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16, ...hairline },
  label: { fontFamily: fonts.medium, fontSize: 15, color: colors.mute },
  value: { flexShrink: 1, textAlign: 'right', fontFamily: fonts.bold, fontSize: 15, color: colors.fg },
  depth: { marginTop: 18, padding: 14, borderRadius: 18, backgroundColor: colors.card },
  depthHead: { flexDirection: 'row', paddingBottom: 8, ...hairline },
  headText: { fontFamily: fonts.semibold, fontSize: 12, color: colors.mute },
  depthRow: { flexDirection: 'row', alignItems: 'center', minHeight: 46, ...hairline },
  colSize: { width: '30%' },
  colAvg: { width: '35%' },
  colImpact: { width: '35%', textAlign: 'right' },
  impactCell: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8 },
  cell: { fontFamily: fonts.bold, fontSize: 14.5, color: colors.fg, fontVariant: ['tabular-nums'] },
  sub: { marginTop: 1, fontFamily: fonts.medium, fontSize: 11.5, color: colors.mute },
  bar: { width: 34, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.1)', overflow: 'hidden' },
  barFill: { height: 4, borderRadius: 2 },
  skel: { flex: 1, height: 14, borderRadius: 7, backgroundColor: 'rgba(255,255,255,0.07)' },
  none: { flex: 1, textAlign: 'right', fontFamily: fonts.medium, fontSize: 13, color: colors.mute },
  fine: { marginTop: 12, fontFamily: fonts.medium, fontSize: 12, lineHeight: 18, color: colors.dim },
  link: { marginTop: 10, flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start' },
  linkText: { fontFamily: fonts.bold, fontSize: 13.5, color: colors.goldSoft },
});
