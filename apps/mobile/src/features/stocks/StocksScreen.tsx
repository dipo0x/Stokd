import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { useT } from '@/lib/i18n';
import { StockRow } from '@/features/home/StockCards';
import { colors, fonts, tracking } from '@/theme';

import { FILTER_LABELS, FILTERS, useStocks } from './useStocks';

/**
 * The Stocks tab: every listed tokenized stock, with filters and a watchlist. A virtualized list,
 * since there are hundreds and each row loads a logo.
 */
export function StocksScreen() {
  const t = useT();
  const insets = useSafeAreaInsets();
  const { stocks, visible, error, load, watch, toggleWatch, filter, setFilter } = useStocks();
  const [refreshing, setRefreshing] = useState(false);

  const header = (
    <>
      <View style={styles.head}>
        <View>
          <Text style={styles.title}>{t('stocks.title')}</Text>
          <Text style={styles.sub}>{stocks ? t('stocks.countOnBase', { n: stocks.length }) : t('stocks.onBase')}</Text>
        </View>
      </View>

      <Pressable accessibilityRole="search" onPress={() => router.push('/search')} style={styles.search}>
        <Icon name="search" size={18} color={colors.mute} strokeWidth={2} />
        <Text style={styles.searchText}>{t('stocks.searchPrompt')}</Text>
      </Pressable>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {FILTERS.map((name) => (
          <Text
            key={name}
            accessibilityRole="button"
            accessibilityState={{ selected: filter === name }}
            onPress={() => {
              Haptics.selectionAsync();
              setFilter(name);
            }}
            style={[styles.chip, filter === name ? styles.chipOn : styles.chipOff]}
          >
            {t(FILTER_LABELS[name])}
          </Text>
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
        renderItem={({ item: s }) => (
          <View style={styles.item}>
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
  chip: { overflow: 'hidden', height: 40, lineHeight: 40, paddingHorizontal: 18, borderRadius: 20, fontFamily: fonts.bold, fontSize: 14 },
  chipOn: { backgroundColor: colors.pill, color: colors.ink },
  chipOff: { backgroundColor: 'rgba(255,255,255,0.08)', color: colors.fg },
  item: { marginHorizontal: 20 },
  empty: { paddingVertical: 28, textAlign: 'center', fontFamily: fonts.medium, fontSize: 14, color: colors.mute },
});
