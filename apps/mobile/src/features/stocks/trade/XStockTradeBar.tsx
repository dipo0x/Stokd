import * as Haptics from 'expo-haptics';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { Liquid } from '@/components/Liquid';
import { TradeBlocked } from '@/features/residence/TradeBlocked';
import type { TradeRoute } from '@/lib/api';
import { useQuery } from '@/lib/cache';
import { useTradeGate } from '@/lib/eligibility';
import { useT } from '@/lib/i18n';
import { queries } from '@/lib/queries';
import { colors, fonts } from '@/theme';

import { usd } from '../detail/fmt';
import { DepositSheet } from './DepositSheet';
import { tokenAmount } from './units';
import { EquivalentBuySheet, EquivalentLabel } from './EquivalentBuySheet';
import { XStockBuySheet, type XStockBuyTarget } from './XStockBuySheet';

type Props = Omit<XStockBuyTarget, 'decimals'> & {
  /** Decimals of the page's own token, used only when the page is the xStock itself. */
  pageDecimals: number;
  pageAddress: string;
};

/**
 * The stock page's Buy bar for a stock bought on Solana. It looks and works like the Base one; there's no
 * Sell, because selling these isn't offered yet.
 */
export function XStockTradeBar({ pageDecimals, pageAddress, ...stock }: Props) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const [buying, setBuying] = useState(false);
  const [deposit, setDeposit] = useState(false);
  // The xStock's own decimals come from its listing; a page opened by mint is the xStock, so it already knows.
  const listed = useQuery(queries.xstocks()).data?.find((x) => x.mint === stock.mint);
  const decimals = listed?.decimals ?? (pageAddress === stock.mint ? pageDecimals : null);
  // Whose token this is (Ondo, Backpack, xStocks) and whether it can be bought now; older servers don't say.
  const eq = useQuery(queries.equivalent(stock.mint)).data?.equivalent ?? null;
  const holdingsQuery = useQuery(queries.eqholdings());
  const xHoldingsQuery = useQuery(queries.xholdings());
  const held = (holdingsQuery.data ?? xHoldingsQuery.data)?.holdings.find((h) => h.mint === stock.mint) ?? null;
  const [resume, setResume] = useState<string | null>(null);

  // A link can land straight on the sheet: /stock/<id>?trade=buy (Ask Stokd and shared links use it).
  const params = useLocalSearchParams<{ trade?: string; order?: string }>();
  const [linkedTrade, setLinkedTrade] = useState<string | undefined>(undefined);
  if (params.trade !== linkedTrade) {
    setLinkedTrade(params.trade);
    if (params.trade === 'buy') setBuying(true);
  }
  // A notification (or the "waiting for you" banner) opens an Ondo order that needs this phone: /stock/<mint>?order=<id>.
  const [linkedOrder, setLinkedOrder] = useState<string | undefined>(undefined);
  if (params.order !== linkedOrder) {
    setLinkedOrder(params.order);
    if (params.order && /^0x[0-9a-fA-F]{64}$/.test(params.order)) {
      setResume(params.order);
      setBuying(true);
    }
  }

  const gate = useTradeGate((eq?.issuer ?? 'xstocks') as TradeRoute);

  return (
    <View pointerEvents="box-none" style={styles.wrap}>
      <View pointerEvents="none" style={[styles.fade, { backgroundImage: 'linear-gradient(180deg, rgba(12,11,10,0), rgba(12,11,10,0.96) 34%, #0C0B0A)' }]} />
      <View style={[styles.bar, { paddingBottom: insets.bottom + 10 }]}>
        {held && held.shares > 0 && (
          <View style={styles.meta}>
            <Text style={styles.metaText} numberOfLines={1}>
              {t('stocks.tradeBar.youHold', { amount: tokenAmount(held.shares), symbol: stock.ticker, value: usd(held.value) })}
            </Text>
          </View>
        )}
        {eq && <EquivalentLabel e={eq} center />}
        {gate.blocked ? (
          <TradeBlocked reason={gate.blocked} />
        ) : (
        <View style={styles.row}>
          <Liquid accessibilityLabel={t('stocks.tradeBar.addMoney')} onPress={() => setDeposit(true)} style={styles.icon}>
            <Icon name="wallet" size={22} color={colors.fg} strokeWidth={1.9} />
          </Liquid>
          <Liquid
            variant="solid"
            gradient={[colors.up, colors.up]}
            haptic="medium"
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              void gate.run(() => setBuying(true));
            }}
            style={styles.buy}
          >
            <Text style={[styles.btnText, { color: colors.ink }]}>{t('stocks.tradeBar.buy', { symbol: stock.ticker })}</Text>
          </Liquid>
        </View>
        )}
      </View>

      {buying &&
        (eq ? (
          <EquivalentBuySheet
            stock={{ ...stock, decimals: decimals ?? eq.decimals }}
            equivalent={eq}
            resume={resume}
            onClose={() => {
              setBuying(false);
              setResume(null);
            }}
            onBought={() => holdingsQuery.refresh()}
          />
        ) : (
          <XStockBuySheet stock={{ ...stock, decimals }} onClose={() => setBuying(false)} onBought={() => xHoldingsQuery.refresh()} />
        ))}
      <DepositSheet visible={deposit} onClose={() => setDeposit(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  // Solid behind the label and button, so the page's text never shows through them.
  fade: { position: 'absolute', left: 0, right: 0, top: -32, bottom: 0 },
  bar: { paddingHorizontal: 16, paddingTop: 10, gap: 10 },
  meta: { alignItems: 'center' },
  metaText: { fontFamily: fonts.semibold, fontSize: 12.5, color: colors.mute },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  icon: { width: 58, height: 58, borderRadius: 29 },
  buy: { flex: 1, height: 58, borderRadius: 29 },
  btnText: { fontFamily: fonts.extrabold, fontSize: 17 },
});
