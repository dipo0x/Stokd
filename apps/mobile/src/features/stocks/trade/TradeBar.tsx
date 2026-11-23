import * as Haptics from 'expo-haptics';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { Liquid } from '@/components/Liquid';
import { TradeBlocked } from '@/features/residence/TradeBlocked';
import { useQuery } from '@/lib/cache';
import { useTradeGate } from '@/lib/eligibility';
import { useT } from '@/lib/i18n';
import { queries } from '@/lib/queries';
import type { TradeSide } from '@/lib/api';
import { colors, fonts } from '@/theme';

import { usd } from '../detail/fmt';
import { DepositSheet } from './DepositSheet';
import { TradeSheet } from './TradeSheet';
import { fromUnits, tokenAmount } from './units';

/** Height the page should leave at the bottom (plus the safe area) so nothing hides behind the bar. */
export const TRADE_BAR_HEIGHT = 112;

type Props = {
  stock: { address: string; symbol: string; decimals: number; icon?: string | null };
  /** NAV, used to value a holding when the pool has no price. */
  nav: number | null;
};

/**
 * Sticky Buy / Sell bar for the stock page. Buy only appears where the token really trades on Base:
 * a stock with no pool says so instead of offering a button that cannot work.
 */
export function TradeBar({ stock, nav }: Props) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const marketQuery = useQuery(queries.stockMarket(stock.address));
  // What the stock list says can be done with it. Older servers don't say; then the pool decides, as before.
  const listed = useQuery(queries.stocks()).data?.find((s) => s.address.toLowerCase() === stock.address.toLowerCase());
  const walletQuery = useQuery(queries.wallet(stock.address));
  const [side, setSide] = useState<TradeSide | null>(null);
  const [deposit, setDeposit] = useState(false);
  // A link can land straight on the sheet: /stock/<address>?trade=buy (Ask Stokd and shared links use it).
  const params = useLocalSearchParams<{ trade?: string }>();
  const [linkedTrade, setLinkedTrade] = useState<string | undefined>(undefined);
  if (params.trade !== linkedTrade) {
    setLinkedTrade(params.trade);
    if (params.trade === 'buy' || params.trade === 'sell') setSide(params.trade);
  }

  const market = marketQuery.data; // undefined while loading, null when there is no pool
  const state = listed?.state;
  // base: a router passed the price check (with or without a pool DexScreener sees).
  const canTrade = state ? state === 'base' : !!market;
  const usdc = BigInt(walletQuery.data?.usdc ?? '0');
  const held = BigInt(walletQuery.data?.stock ?? '0');
  const heldAmount = fromUnits(held, stock.decimals);
  const unit = market?.priceUsd ?? nav;
  // Not for US persons: asks where they live first, or says trading is closed instead of showing Buy.
  const gate = useTradeGate('base');
  const open = (s: TradeSide) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    void gate.run(() => setSide(s));
  };

  // Bought as another issuer's token instead: that buy has its own bar, never a dead Base one.
  if (state === 'equivalent') return null;

  return (
    <View pointerEvents="box-none" style={styles.wrap}>
      <View pointerEvents="none" style={[styles.fade, { backgroundImage: 'linear-gradient(180deg, rgba(12,11,10,0), rgba(12,11,10,0.72) 55%)' }]} />
      <View style={[styles.bar, { paddingBottom: insets.bottom + 10 }]}>
        {gate.blocked ? (
          <TradeBlocked reason={gate.blocked} />
        ) : canTrade ? (
          <>
            {held > 0n && unit != null && (
              <View style={styles.meta}>
                <Text style={styles.metaText} numberOfLines={1}>
                  {t('stocks.tradeBar.youHold', { amount: tokenAmount(heldAmount), symbol: stock.symbol, value: usd(heldAmount * unit) })}
                </Text>
              </View>
            )}
            <View style={styles.row}>
              <Liquid accessibilityLabel={t('stocks.tradeBar.addMoney')} onPress={() => setDeposit(true)} style={styles.icon}>
                <Icon name="wallet" size={22} color={colors.fg} strokeWidth={1.9} />
              </Liquid>
              {held > 0n && (
                <Liquid tint="rgba(255,77,79,0.28)" onPress={() => open('sell')} style={styles.sell}>
                  <Text style={[styles.btnText, { color: '#FF7B7D' }]}>{t('stocks.tradeBar.sell')}</Text>
                </Liquid>
              )}
              <Liquid variant="solid" gradient={[colors.up, colors.up]} haptic="medium" onPress={() => open('buy')} style={styles.buy}>
                <Text style={[styles.btnText, { color: colors.ink }]}>{t('stocks.tradeBar.buy', { symbol: stock.symbol })}</Text>
              </Liquid>
            </View>
          </>
        ) : (
          <Liquid haptic="none" squash={0.97} style={styles.none}>
            <View style={{ alignItems: 'center' }}>
            <Text style={styles.noneTitle}>
              {state === 'not_issued'
                ? t('stocks.base.notIssued')
                : state === 'issued'
                  ? t('stocks.base.issued')
                  : market === undefined
                    ? t('stocks.tradeBar.checking')
                    : t('stocks.tradeBar.noMarket')}
            </Text>
            {(state === 'not_issued' || state === 'issued' || market === null) && (
              <Text style={styles.noneNote}>
                {state === 'not_issued'
                  ? t('stocks.base.notIssuedNote', { symbol: stock.symbol })
                  : state === 'issued'
                    ? t('stocks.base.issuedNote', { symbol: stock.symbol })
                    : t('stocks.tradeBar.noMarketNote', { symbol: stock.symbol })}
              </Text>
            )}
            </View>
          </Liquid>
        )}
      </View>

      <TradeSheet
        visible={side !== null && canTrade}
        side={side ?? 'buy'}
        stock={stock}
        usdc={usdc}
        held={held}
        onClose={() => setSide(null)}
        onTraded={() => walletQuery.refresh()}
        onAddMoney={() => setDeposit(true)}
      />
      <DepositSheet visible={deposit} onClose={() => setDeposit(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  // A soft shade under the floating glass, so the page shows through it without fighting the labels.
  fade: { position: 'absolute', left: 0, right: 0, top: -28, bottom: 0 },
  bar: { paddingHorizontal: 16, paddingTop: 10, gap: 10 },
  meta: { alignItems: 'center' },
  metaText: { fontFamily: fonts.semibold, fontSize: 12.5, color: colors.mute },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  icon: { width: 58, height: 58, borderRadius: 29 },
  buy: { flex: 1, height: 58, borderRadius: 29 },
  sell: { width: 96, height: 58, borderRadius: 29 },
  btnText: { fontFamily: fonts.extrabold, fontSize: 17 },
  none: { height: 58, borderRadius: 29 },
  noneTitle: { fontFamily: fonts.bold, fontSize: 15, color: colors.fg },
  noneNote: { marginTop: 1, fontFamily: fonts.medium, fontSize: 11.5, color: colors.mute },
});
