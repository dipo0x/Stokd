import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassIconButton } from '@/components/GlassIconButton';
import { StockRow } from '@/features/home/StockCards';
import { colors, fonts, tracking } from '@/theme';

import { FILTERS, useStocks } from './useStocks';

/**
 * The Stocks tab: every listed tokenized stock, with filters and a watchlist. A virtualized list,
 * since there are hundreds and each row loads a logo.
 */
export function StocksScreen() {
  const insets = useSafeAreaInsets();
  const { stocks, visible, error, load, watch, toggleWatch, filter, setFilter } = useStocks();
  const [refreshing, setRefreshing] = useState(false);

  const header = (
    <>
      <View style={styles.head}>
        <View>
          <Text style={styles.title}>Stocks</Text>
          <Text style={styles.sub}>{stocks ? `${stocks.length} tokenized stocks on Base` : 'Tokenized stocks on Base'}</Text>
        </View>
        <GlassIconButton icon="search" accessibilityLabel="Search" onPress={() => router.push('/search')} />
      </View>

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
            {name}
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
              ? 'Loading stocks…'
              : error
                ? 'Couldn’t reach the server. Pull down to retry.'
                : filter === 'Watchlist'
                  ? 'Tap the star on a stock to watch it here.'
                  : 'No stocks listed yet.'}
          </Text>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  tint: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 380,
    backgroundImage: 'linear-gradient(180deg, rgba(120,100,80,0.5), rgba(107,91,74,0))',
  },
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
