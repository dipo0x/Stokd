import * as Haptics from 'expo-haptics';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import type { Stock } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { StateTag } from '@/features/stocks/StateTag';
import { PriceSourceLine } from '@/features/stocks/detail/PriceSourceLine';
import { colors, fonts, tracking } from '@/theme';

import { pctLabel } from './Change';
import { compactDollars } from './format';
import { Sparkline } from './Sparkline';
import { TickerBadge } from './TickerBadge';

export const tickerOfStock = (s: Pick<Stock, 'symbol'>) => s.symbol.replace(/c$/, '');

/** "$182.40", or an en dash while the stock has no price feed. */
export const priceLabel = (s: Stock) =>
  s.price ? `$${Number(s.price.value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—';

const toneOf = (pct: number | null | undefined) => (pct == null ? colors.mute : pct >= 0 ? colors.up : colors.down);

/** Red or green pill with the 24h move: "−4.86%". */
export function MovePill({ pct }: { pct: number | null | undefined }) {
  if (pct == null) return null;
  const up = pct >= 0;
  return (
    <View style={[styles.movePill, { backgroundColor: up ? 'rgba(47,213,116,0.16)' : 'rgba(255,77,79,0.16)' }]}>
      <Text style={[styles.movePillText, { color: up ? colors.up : colors.down }]}>{pctLabel(pct)}</Text>
    </View>
  );
}

export const HOT_CARD_WIDTH = 264;

/** Hot card, Desk-style: logo, ticker and price on top, the 24h move as a pill, squad activity below. */
export function HotStockCard({ stock, onPress }: { stock: Stock; onPress: () => void }) {
  const t = useT();
  const ticker = tickerOfStock(stock);
  const pct = stock.price?.change24hPct;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('home.hot.a11y', { name: stock.name, price: priceLabel(stock), move: pctLabel(pct) })}
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        onPress();
      }}
      style={({ pressed }) => [
        styles.hot,
        pressed && { opacity: 0.88 },
      ]}
    >
      <View style={styles.hotTop}>
        <TickerBadge ticker={ticker} size={52} icon={stock.icon} />
        <View style={styles.hotText}>
          <View style={styles.nameLine}>
            <Text style={styles.hotSymbol}>{ticker}</Text>
          </View>
          <Text style={styles.hotPrice}>{priceLabel(stock)}</Text>
        </View>
        <MovePill pct={pct} />
      </View>
      <View style={styles.divider} />
      <View style={styles.hotFoot}>
        <View style={[styles.liveDot, { backgroundColor: toneOf(pct) }]} />
        <Text style={styles.hotMeta} numberOfLines={1}>
          {stock.openSquads > 0 ? t('home.hot.meta', { count: stock.openSquads, amount: compactDollars(BigInt(stock.stacked)) }) : stock.name}
        </Text>
        {stock.price?.spark && <Sparkline data={stock.price.spark} width={72} height={26} fill={false} />}
      </View>
    </Pressable>
  );
}

/** Compact ticker for the horizontal strip: logo, ticker, price, move. */
export function TickerChip({ stock, onPress }: { stock: Stock; onPress: () => void }) {
  const ticker = tickerOfStock(stock);
  const pct = stock.price?.change24hPct;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${ticker}, ${priceLabel(stock)}, ${pctLabel(pct)}`}
      onPress={() => {
        Haptics.selectionAsync();
        onPress();
      }}
      style={({ pressed }) => [styles.chip, pressed && { opacity: 0.7 }]}
    >
      {stock.price?.spark && stock.price.spark.length > 1 && (
        <View style={styles.chipChart}>
          <Sparkline data={stock.price.spark} width={92} height={52} />
        </View>
      )}
      <TickerBadge ticker={ticker} size={46} icon={stock.icon} />
      <View>
        <View style={styles.nameLine}>
          <Text style={styles.chipSymbol}>{ticker}</Text>
        </View>
        <Text style={styles.chipPrice}>{priceLabel(stock)}</Text>
        <Text style={[styles.chipMove, { color: toneOf(pct) }]}>{pctLabel(pct)}</Text>
      </View>
    </Pressable>
  );
}

/** One row of the stock list: logo, ticker and name, a small chart, then price and the 24h move. */
export function StockRow({
  stock,
  watched,
  onToggleWatch,
  onPress,
}: {
  stock: Stock;
  watched?: boolean;
  /** Shows the watchlist star when given. */
  onToggleWatch?: () => void;
  onPress: () => void;
}) {
  const t = useT();
  const ticker = tickerOfStock(stock);
  const pct = stock.price?.change24hPct;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${stock.name}, ${priceLabel(stock)}`}
      onPress={() => {
        Haptics.selectionAsync();
        onPress();
      }}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}
    >
      <TickerBadge ticker={ticker} size={46} icon={stock.icon} />
      <View style={styles.rowText}>
        <View style={styles.rowTitleLine}>
          <Text style={styles.rowTitle} numberOfLines={1}>
            {ticker}
          </Text>
          <StateTag state={stock.state} />
          {stock.openSquads > 0 && (
            <View style={styles.tag}>
              <Text style={styles.tagText}>{t('home.row.open', { count: stock.openSquads })}</Text>
            </View>
          )}
        </View>
        <Text style={styles.rowSub} numberOfLines={1}>
          {stock.name}
        </Text>
      </View>
      {stock.price?.spark && (
        <View style={styles.rowChart}>
          <Sparkline data={stock.price.spark} width={56} height={26} fill={false} />
        </View>
      )}
      <View style={styles.rowRight}>
        <Text style={styles.rowPrice}>{priceLabel(stock)}</Text>
        {pct != null && <Text style={[styles.rowMove, { color: toneOf(pct) }]}>{pctLabel(pct)}</Text>}
        <PriceSourceLine price={stock.price} notIssued={stock.state === 'not_issued'} style={styles.rowSource} />
      </View>
      {onToggleWatch && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={watched ? t('home.watch.remove') : t('home.watch.add')}
          hitSlop={10}
          onPress={() => {
            Haptics.selectionAsync();
            onToggleWatch();
          }}
          style={styles.star}
        >
          <Icon name="star" size={18} color={watched ? '#FFC857' : 'rgba(255,255,255,0.3)'} filled={watched} />
        </Pressable>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  movePill: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  movePillText: { fontFamily: fonts.bold, fontSize: 14 },

  // Neutral glass, no ticker tint: the colour on this card is the move pill and nothing else.
  hot: {
    width: HOT_CARD_WIDTH,
    padding: 18,
    gap: 14,
    borderRadius: 28,
    backgroundColor: '#1E1C1B',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  hotTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  hotText: { flex: 1, gap: 2 },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  hotSymbol: { fontFamily: fonts.extrabold, fontSize: 17, letterSpacing: tracking(-1.5, 17), color: colors.fg },
  hotPrice: { fontFamily: fonts.semibold, fontSize: 15, color: colors.subtle, fontVariant: ['tabular-nums'] },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.12)' },
  hotFoot: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  liveDot: { width: 7, height: 7, borderRadius: 4 },
  hotMeta: { flex: 1, fontFamily: fonts.medium, fontSize: 14, color: colors.subtle },

  chip: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingRight: 22 },
  chipChart: { marginRight: 6 },
  chipSymbol: { fontFamily: fonts.extrabold, fontSize: 16, letterSpacing: tracking(-1, 16), color: colors.fg },
  chipPrice: { fontFamily: fonts.bold, fontSize: 15, color: colors.fg, fontVariant: ['tabular-nums'] },
  chipMove: { fontFamily: fonts.extrabold, fontSize: 14 },

  row: { paddingVertical: 11, flexDirection: 'row', alignItems: 'center', gap: 12 },
  // The name side keeps room for a 5-letter ticker; the price side gives way (its source line ellipsizes).
  rowText: { flex: 1, minWidth: 76, gap: 3 },
  rowTitleLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  rowTitle: { flexShrink: 0, fontFamily: fonts.extrabold, fontSize: 17, letterSpacing: tracking(-1.2, 17), color: colors.fg },
  tag: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 7, backgroundColor: 'rgba(217,208,174,0.14)' },
  tagText: { fontFamily: fonts.bold, fontSize: 11.5, color: colors.goldSoft },
  rowSub: { fontFamily: fonts.medium, fontSize: 13.5, color: colors.mute },
  rowChart: { width: 56, height: 26 },
  rowRight: { alignItems: 'flex-end', gap: 3, minWidth: 84, maxWidth: 132, flexShrink: 1 },
  rowSource: { fontSize: 10.5, maxWidth: 132 },
  rowPrice: { fontFamily: fonts.extrabold, fontSize: 17, letterSpacing: tracking(-1, 17), color: colors.fg },
  rowMove: { fontFamily: fonts.extrabold, fontSize: 14.5 },
  star: { width: 30, height: 34, alignItems: 'center', justifyContent: 'center' },
});
