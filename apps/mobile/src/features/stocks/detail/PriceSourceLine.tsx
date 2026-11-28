import { StyleSheet, Text, type StyleProp, type TextStyle } from 'react-native';

import type { PriceInfo } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { chartSourceText, priceSourceText } from '@/lib/priceSource';
import { colors, fonts } from '@/theme';

/**
 * The small line under a price that says what it is and when: "Chainlink NAV · 15:59 ET",
 * "NYSE last sale × 1.02 · Closed", "Share price · Nasdaq last sale · Closed" for a stock no token exists for.
 * Renders nothing when the price has no known source. Same wording as the website.
 */
export function PriceSourceLine({ price, notIssued, style }: { price: PriceInfo | null | undefined; notIssued?: boolean; style?: StyleProp<TextStyle> }) {
  const t = useT();
  const text = priceSourceText(price, t, { notIssued });
  if (!text) return null;
  return (
    <Text style={[styles.line, style]} numberOfLines={1}>
      {text}
    </Text>
  );
}

/** The stock page's line: the pool when the live pool price is shown, otherwise the page's own price. */
export function HeaderPriceSource({ price, live, style }: { price: PriceInfo | null | undefined; live: boolean; style?: StyleProp<TextStyle> }) {
  const shown: PriceInfo | null | undefined = live ? { value: '', updatedAt: new Date().toISOString(), change24hPct: null, spark: null, source: 'pool' } : price;
  return <PriceSourceLine price={shown} notIssued={!live && price?.basis === 'share'} style={style} />;
}

const styles = StyleSheet.create({
  line: { fontFamily: fonts.medium, fontSize: 11.5, color: colors.mute },
});

/** Under the chart: where its points come from. The live view is the token's pool. */
export function ChartSourceLine({
  chart,
  live,
  multiplier,
  style,
}: {
  chart: { source?: 'chainlink' | 'pool' | 'nasdaq' | 'history' | null; basis?: 'token' | 'share' } | null | undefined;
  live: boolean;
  multiplier?: number;
  style?: StyleProp<TextStyle>;
}) {
  const t = useT();
  const text = live ? chartSourceText({ source: 'pool' }, t) : chart?.source === 'chainlink' ? t('price.chainlink') : chartSourceText(chart, t, multiplier);
  if (!text) return null;
  return (
    <Text style={[styles.line, style]} numberOfLines={2}>
      {text}
    </Text>
  );
}
