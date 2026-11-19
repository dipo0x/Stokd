import { StyleSheet, Text, View } from 'react-native';

import { useQuery } from '@/lib/cache';
import { useT } from '@/lib/i18n';
import { queries } from '@/lib/queries';
import { colors, fonts } from '@/theme';

import { PortfolioView } from './PortfolioView';

/** The Portfolio tab: the signed-in user's own holdings. */
export function OwnPortfolio() {
  const t = useT();
  const handle = useQuery(queries.me()).data?.handle ?? null;

  return (
    <View style={styles.root}>
      {handle ? <PortfolioView handle={handle} own /> : <Text style={styles.loading}>{t('common.loading')}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  loading: { marginTop: 120, textAlign: 'center', fontFamily: fonts.medium, fontSize: 15, color: colors.mute },
});
