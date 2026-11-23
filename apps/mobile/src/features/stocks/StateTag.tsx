import { StyleSheet, Text, View } from 'react-native';

import type { StockState } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { colors, fonts } from '@/theme';

/**
 * A quiet tag on list rows that can't be bought: "Not issued" (Coinbase hasn't minted any) or "No market"
 * (tokens exist, nothing on Base fills a buy). Buyable rows get nothing.
 */
export function StateTag({ state }: { state?: StockState }) {
  const t = useT();
  if (state !== 'issued' && state !== 'not_issued') return null;
  return (
    <View style={styles.tag}>
      <Text style={styles.text}>{state === 'not_issued' ? t('stocks.tag.notIssued') : t('stocks.tag.issued')}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  tag: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  text: { fontFamily: fonts.semibold, fontSize: 11, color: colors.mute },
});
