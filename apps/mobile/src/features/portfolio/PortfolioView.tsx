import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassIconButton } from '@/components/GlassIconButton';
import { Icon } from '@/components/Icon';
import { avatarBg, isAvatarId } from '@/features/avatars/Avatar';
import { Person } from '@/features/avatars/Person';
import { dollars, formatShares, memberSince } from '@/features/home/numbers';
import { paletteFor, TickerBadge } from '@/features/home/TickerBadge';
import { useQuery } from '@/lib/cache';
import { queries } from '@/lib/queries';
import { countryByCode } from '@/lib/countries';
import { colors, fonts, tracking, vivid } from '@/theme';

type Props = {
  handle: string;
  /** Your own portfolio: sits in the tab bar, so no back button and a settings gear instead. */
  own?: boolean;
};

export function PortfolioView({ handle, own }: Props) {
  const insets = useSafeAreaInsets();
  const portfolio = useQuery(queries.portfolio(handle));
  const data = portfolio.data ?? null;
  const error = !!portfolio.error;
  const load = portfolio.refresh;
  const [refreshing, setRefreshing] = useState(false);

  const avatar = data?.user.avatar;
  const glow = isAvatarId(avatar) ? avatarBg(avatar) : '#6B5B4A';
  const holdings = data?.holdings ?? [];
  const totalSquads = holdings.reduce((n, h) => n + h.squads, 0);
  const bottom = own ? 32 : insets.bottom + 40;

  return (
    <View style={styles.root}>
      <View pointerEvents="none" style={[styles.tint, { backgroundImage: `linear-gradient(180deg, ${glow}99, ${glow}00)` }]} />
      <ScrollView
        showsVerticalScrollIndicator={false}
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
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: bottom }}
      >
        <View style={styles.top}>
          {own ? (
            <GlassIconButton icon="settings" accessibilityLabel="Settings" onPress={() => router.push('/settings')} />
          ) : (
            <GlassIconButton
              icon="chevronLeft"
              accessibilityLabel="Back"
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))}
            />
          )}
          <GlassIconButton
            icon="share"
            accessibilityLabel="Share portfolio"
            onPress={() => router.push({ pathname: '/share/[handle]', params: { handle } })}
          />
        </View>

        <View style={styles.profile}>
          <Person avatar={avatar} size={84} />
          <View style={styles.profileText}>
            <Text style={styles.handle}>@{handle}</Text>
            <Text style={styles.meta}>
              {[countryByCode(data?.user.country)?.name, data ? `Stacking since ${memberSince(data.user.joinedAt)}` : null]
                .filter(Boolean)
                .join('  ·  ')}
            </Text>
          </View>
        </View>

        <View style={styles.hero}>
          <Text style={styles.heroLabel}>Invested</Text>
          <Text style={styles.heroValue}>{data ? dollars(data.invested) : '$0.00'}</Text>
          <View style={styles.chips}>
            <View style={[styles.chip, { backgroundColor: 'rgba(139,124,255,0.18)' }]}>
              <Text style={[styles.chipText, { color: vivid.violet }]}>
                {totalSquads} {totalSquads === 1 ? 'squad' : 'squads'}
              </Text>
            </View>
            <View style={[styles.chip, { backgroundColor: 'rgba(255,200,87,0.16)' }]}>
              <Text style={[styles.chipText, { color: vivid.amber }]}>{data?.openSeats ?? 0} filling now</Text>
            </View>
            <View style={[styles.chip, { backgroundColor: 'rgba(110,231,183,0.16)' }]}>
              <Text style={[styles.chipText, { color: vivid.mint }]}>{holdings.length} stocks</Text>
            </View>
          </View>
        </View>

        <Text style={styles.h2}>Holdings{holdings.length ? ` (${holdings.length})` : ''}</Text>
        {error && !data ? (
          <Text accessibilityRole="button" onPress={load} style={styles.note}>
            Couldn’t load this portfolio. Tap to retry.
          </Text>
        ) : holdings.length === 0 ? (
          <View style={styles.empty}>
            <Icon name="user" size={22} color={colors.mute} />
            <Text style={styles.emptyText}>{data ? 'Nothing held yet. Shares land here once a squad fills.' : 'Loading…'}</Text>
          </View>
        ) : (
          <View style={styles.list}>
            {holdings.map((h) => {
              const ticker = (h.symbol ?? '?').replace(/c$/, '');
              const p = paletteFor(ticker);
              return (
                <View key={h.stock} style={[styles.holding, { backgroundImage: `linear-gradient(100deg, ${p.tint}, rgba(26,25,23,0) 75%)` }]}>
                  <TickerBadge ticker={ticker} size={46} />
                  <View style={styles.holdingText}>
                    <Text style={styles.holdingName}>{h.symbol ?? 'Stock'}</Text>
                    <Text style={styles.holdingNote}>
                      {h.squads} {h.squads === 1 ? 'squad' : 'squads'}
                    </Text>
                  </View>
                  <View style={styles.holdingRight}>
                    <Text style={styles.holdingShares}>{formatShares(h.shares, h.decimals)}</Text>
                    <Text style={styles.holdingNote}>{dollars(h.invested)} in</Text>
                  </View>
                </View>
              );
            })}
          </View>
        )}

        <Pressable
          accessibilityRole="button"
          onPress={() => router.push({ pathname: '/share/[handle]', params: { handle } })}
          style={({ pressed }) => [styles.shareBtn, pressed && { opacity: 0.85 }]}
        >
          <Icon name="share" size={18} color={colors.ink} />
          <Text style={styles.shareText}>{own ? 'Share my portfolio' : `Share @${handle}`}</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  tint: { position: 'absolute', top: 0, left: 0, right: 0, height: 460 },
  top: { marginHorizontal: 20, flexDirection: 'row', justifyContent: 'space-between' },
  profile: { marginHorizontal: 20, marginTop: 24, flexDirection: 'row', alignItems: 'center', gap: 16 },
  profileText: { flex: 1, gap: 4 },
  handle: { fontFamily: fonts.extrabold, fontSize: 28, letterSpacing: tracking(-3.5, 28), color: colors.fg },
  meta: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 14 * 1.35, color: colors.body },
  hero: { marginHorizontal: 20, marginTop: 28, gap: 6 },
  heroLabel: { fontFamily: fonts.semibold, fontSize: 14, color: colors.body },
  heroValue: { fontFamily: fonts.extrabold, fontSize: 52, letterSpacing: tracking(-5, 52), color: colors.fg },
  chips: { marginTop: 8, flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999 },
  chipText: { fontFamily: fonts.bold, fontSize: 13 },
  h2: { marginHorizontal: 20, marginTop: 32, fontFamily: fonts.extrabold, fontSize: 22, letterSpacing: tracking(-3, 22), color: colors.fg },
  note: { marginHorizontal: 20, marginTop: 14, fontFamily: fonts.semibold, fontSize: 14, color: vivid.violet },
  empty: {
    marginHorizontal: 20,
    marginTop: 12,
    padding: 20,
    gap: 10,
    borderRadius: 24,
    backgroundColor: colors.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.07)',
  },
  emptyText: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 14 * 1.4, color: colors.mute },
  list: { marginHorizontal: 20, marginTop: 10, gap: 8 },
  holding: {
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 22,
    backgroundColor: colors.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  holdingText: { flex: 1, gap: 2 },
  holdingName: { fontFamily: fonts.bold, fontSize: 16, color: colors.fg },
  holdingNote: { fontFamily: fonts.medium, fontSize: 13, color: colors.mute },
  holdingRight: { alignItems: 'flex-end', gap: 2 },
  holdingShares: { fontFamily: fonts.extrabold, fontSize: 17, color: vivid.mint },
  shareBtn: {
    marginHorizontal: 20,
    marginTop: 24,
    height: 54,
    borderRadius: 27,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundImage: 'linear-gradient(180deg, #EFE5BD, #B8AE7E)',
  },
  shareText: { fontFamily: fonts.bold, fontSize: 16, color: colors.ink },
});
