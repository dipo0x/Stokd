import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { isBuyable, resumeTime, type Stock } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { StockRow } from '@/features/home/StockCards';
import { colors, fonts, tracking, vivid } from '@/theme';

import { useBuying } from './trade/useBuying';
import { FILTER_LABELS, FILTERS, useStocks } from './useStocks';
import { GlassChip } from '@/components/Glass';
import { PendingOndoBanner } from '@/features/equivalents/PendingOndoBanner';

/**
 * The Stocks tab: every tokenized stock, bought on Base or on Solana, in one list with filters and a watchlist. A virtualized list,
 * since there are hundreds and each row loads a logo.
 */
export function StocksScreen() {
  const t = useT();
  const insets = useSafeAreaInsets();
  const { stocks, visible, error, load, watch, toggleWatch, filter, setFilter } = useStocks();
  const [refreshing, setRefreshing] = useState(false);
  const buying = useBuying();
  /** Where a stock sits: buyable now, buyable but paused (the weekend and holiday pause covers every stock), or watch only. */
  const groupOf = (s: Stock) => (!isBuyable(s) ? 'watch' : buying.paused ? 'paused' : 'open');
  const grouped = filter === 'Buyable' || filter === 'All';

  const header = (
    <>
      <View style={styles.head}>
        <View>
          <Text style={styles.title}>{t('stocks.title')}</Text>
          <Text style={styles.sub}>{stocks ? t('stocks.countAll', { n: stocks.length }) : t('stocks.allStocks')}</Text>
        </View>
      </View>

      <PendingOndoBanner style={{ marginHorizontal: 20, marginTop: 14 }} />
      <Pressable accessibilityRole="search" onPress={() => router.push('/search')} style={styles.search}>
        <Icon name="search" size={18} color={colors.mute} strokeWidth={2} />
        <Text style={styles.searchText}>{t('stocks.searchPrompt')}</Text>
      </Pressable>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {FILTERS.map((name) => (
          <GlassChip key={name} label={t(FILTER_LABELS[name])} selected={filter === name} onPress={() => setFilter(name)} />
        ))}
      </ScrollView>
    </>
  );

  return (
    <View style={styles.root}>
      <View pointerEvents="none" style={styles.tint} />
      <FlatList
        data={visible}
        keyExtractor={(s) => s.address}
        ListHeaderComponent={header}
        initialNumToRender={14}
        windowSize={7}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingTop: insets.top + 12, paddingBottom: 32 }}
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
        renderItem={({ item: s, index }) => (
          <View style={styles.item}>
            {grouped && (index === 0 || groupOf(visible[index - 1]) !== groupOf(s)) && (
              <Text style={[styles.section, groupOf(s) === 'open' && { color: colors.up }, groupOf(s) === 'paused' && { color: vivid.amber }]}>
                {groupOf(s) === 'open' ? t('stocks.section.open') : groupOf(s) === 'paused' ? t('stocks.section.paused', { when: resumeTime(buying.resumesAt) }) : t('stocks.section.watch')}
              </Text>
            )}
            <StockRow
              stock={s}
              watched={watch.includes(s.address)}
              onToggleWatch={() => toggleWatch(s.address)}
              onPress={() => router.push({ pathname: '/stock/[address]', params: { address: s.address } })}
            />
          </View>
        )}
        ListEmptyComponent={
          <Text style={styles.empty}>
            {stocks === null
              ? t('stocks.loading')
              : error
                ? t('stocks.unreachable')
                : filter === 'Watchlist'
                  ? t('stocks.watchlistEmpty')
                  : t('stocks.none')}
          </Text>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  search: { marginHorizontal: 20, marginTop: 14, height: 48, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.08)' },
  searchText: { fontFamily: fonts.medium, fontSize: 15, color: colors.mute },
  root: { flex: 1, backgroundColor: colors.bg },
  tint: { display: 'none' },
  head: { marginHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontFamily: fonts.extrabold, fontSize: 32, letterSpacing: tracking(-4, 32), color: colors.fg },
  sub: { marginTop: 2, fontFamily: fonts.medium, fontSize: 14, color: colors.mute },
  chips: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 6, gap: 8 },
  item: { marginHorizontal: 20 },
  section: { paddingTop: 14, paddingBottom: 4, fontFamily: fonts.semibold, fontSize: 12, letterSpacing: 0.6, textTransform: 'uppercase', color: colors.mute },
  empty: { paddingVertical: 28, textAlign: 'center', fontFamily: fonts.medium, fontSize: 14, color: colors.mute },
});
