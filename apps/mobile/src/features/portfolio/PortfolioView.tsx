import { useStockIcons } from '@/features/stocks/useStockIcons';
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassIconButton } from '@/components/GlassIconButton';
import { Icon } from '@/components/Icon';
import { BoostVault } from '@/features/boost/BoostVault';
import { Person } from '@/features/avatars/Person';
import { formatShares, memberSince } from '@/features/home/numbers';
import { Change } from '@/features/home/Change';
import { Sparkline } from '@/features/home/Sparkline';
import { PortfolioHistory } from '@/features/portfolio/PortfolioHistory';
import { TickerBadge } from '@/features/home/TickerBadge';
import { useStocks } from '@/features/stocks/useStocks';
import { useQuery } from '@/lib/cache';
import { localMoney, localMoneyUnits, useCurrency } from '@/lib/currency';
import { queries } from '@/lib/queries';
import { countryByCode, flagOf } from '@/lib/countries';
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
  const boosts = useQuery(data?.user.address ? queries.walletBoosts(data.user.address) : null);
  const error = !!portfolio.error;
  const load = portfolio.refresh;
  const [refreshing, setRefreshing] = useState(false);
  const [copied, setCopied] = useState(false);
  const perf = data?.performance ?? null;
  useCurrency();
  const money = localMoney;
  const headline = perf ? Number(perf.value) / 1e6 : data ? Number(data.invested) / 1e6 : 0;
  const [whole, cents] = money(headline).split('.');
  const pnl = perf ? Number(perf.pnl) / 1e6 : 0;
  const totalInvested = data ? Number(data.invested) : 0;

  const avatar = data?.user.avatar;
  const balance = useQuery(own ? queries.balance() : null);
  const cash = balance.data != null ? BigInt(balance.data) : null;
  const { stocks } = useStocks();
  const iconOf = useStockIcons();
  const sparkOf = useMemo(() => new Map((stocks ?? []).map((st) => [st.address.toLowerCase(), st.price?.spark ?? null])), [stocks]);
  const holdings = data?.holdings ?? [];
  const totalSquads = holdings.reduce((n, h) => n + h.squads, 0);
  const bottom = own ? 32 : insets.bottom + 40;

  const up = pnl >= 0;

  return (
    <View style={styles.root}>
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
            <GlassIconButton icon="chevronLeft" accessibilityLabel="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))} />
          )}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {own && <GlassIconButton icon="clock" accessibilityLabel="Activity" onPress={() => router.push('/activity')} />}
            <GlassIconButton icon="share" accessibilityLabel="Share portfolio" onPress={() => router.push({ pathname: '/share/[handle]', params: { handle } })} />
          </View>
        </View>

        <View style={styles.profile}>
          <Person avatar={avatar} size={72} />
          <View style={styles.profileText}>
            <Text style={styles.handle} numberOfLines={1}>@{handle}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Copy wallet address"
              disabled={!data}
              onPress={async () => {
                if (!data) return;
                await Clipboard.setStringAsync(data.user.address);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
              style={styles.addr}
            >
              <Text style={styles.addrText}>{data ? `${data.user.address.slice(0, 6)}…${data.user.address.slice(-4)}` : '…'}</Text>
              <Icon name={copied ? 'check' : 'copy'} size={13} color={copied ? vivid.mint : colors.mute} />
            </Pressable>
          </View>
        </View>
        <Text style={styles.meta}>
          {[data?.user.country ? `${flagOf(data.user.country)} ${countryByCode(data.user.country)?.name ?? ''}`.trim() : null, data ? `Since ${memberSince(data.user.joinedAt)}` : null].filter(Boolean).join('  ·  ')}
        </Text>
        <Text style={styles.facts}>
          <Text style={styles.factNum}>{holdings.length}</Text> {holdings.length === 1 ? 'stock' : 'stocks'}
          {'   '}
          <Text style={styles.factNum}>{totalSquads}</Text> {totalSquads === 1 ? 'squad' : 'squads'}
          {'   '}
          <Text style={styles.factNum}>{data?.openSeats ?? 0}</Text> filling
        </Text>

        <View style={styles.hero}>
          <Text style={styles.heroValue}>
            {whole}
            <Text style={styles.heroCents}>.{cents}</Text>
          </Text>
          {perf ? (
            <View style={styles.pnlRow}>
              <Text style={[styles.pnlText, { color: up ? colors.up : colors.down }]}>
                {up ? '+' : '−'}{money(Math.abs(pnl))}
              </Text>
              {perf.pnlPct != null && <Change pct={perf.pnlPct} size={14} />}
              <Text style={styles.pnlNote}>all time</Text>
            </View>
          ) : (
            <Text style={styles.pnlNote}>Invested across {holdings.length} {holdings.length === 1 ? 'stock' : 'stocks'}</Text>
          )}
        </View>

        {data?.user.handle && <PortfolioHistory handle={data.user.handle} />}

        {holdings.length > 1 && totalInvested > 0 && (
          <View style={styles.allocBar}>
            {holdings.map((h) => (
              <View key={h.stock} style={{ flex: Math.max(Number(h.invested), 1), backgroundColor: allocColor(h.symbol) }} />
            ))}
          </View>
        )}

        {own && (
          <>
            <View style={styles.rule} />
            <Pressable accessibilityRole="button" onPress={() => router.push('/add-money')} style={styles.balanceRow}>
              <Icon name="wallet" size={18} color={colors.goldSoft} strokeWidth={1.9} />
              <Text style={styles.balanceLabel}>Cash</Text>
              <Text style={styles.balanceValue}>{cash != null ? localMoneyUnits(cash) : '…'}</Text>
              <Text style={styles.addFunds}>Add funds</Text>
              <Icon name="chevronRight" size={16} color={colors.goldSoft} />
            </Pressable>
            <View style={styles.rule} />
            <View style={styles.actions}>
              <Pressable accessibilityRole="button" onPress={() => router.push('/add-money')} style={({ pressed }) => [styles.deposit, pressed && { opacity: 0.85 }]}>
                <Icon name="plus" size={16} color={colors.ink} strokeWidth={2.4} />
                <Text style={styles.depositText}>Deposit</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={() => router.push('/add-money/receive')} style={({ pressed }) => [styles.receive, pressed && { opacity: 0.7 }]}>
                <Icon name="qr" size={16} color={colors.fg} strokeWidth={2} />
                <Text style={styles.receiveText}>Receive</Text>
              </Pressable>
            </View>
          </>
        )}

        <BoostVault boosts={boosts.data?.boosts ?? []} />

        <Text style={styles.h2}>Holdings</Text>
        <View style={styles.rule} />
        {error && !data ? (
          <Text accessibilityRole="button" onPress={load} style={styles.note}>
            Couldn’t load this portfolio. Tap to retry.
          </Text>
        ) : holdings.length === 0 ? (
          <Text style={styles.emptyText}>{data ? 'Nothing held yet. Shares land here once a squad fills.' : 'Loading…'}</Text>
        ) : (
          holdings.map((h, i) => {
            const ticker = (h.symbol ?? '?').replace(/c$/, '');
            const spark = sparkOf.get(h.stock.toLowerCase()) ?? null;
            return (
              <Pressable
                key={h.stock}
                accessibilityRole="button"
                onPress={() => router.push({ pathname: '/stock/[address]', params: { address: h.stock } })}
                style={({ pressed }) => [styles.holding, i > 0 && styles.holdingRule, pressed && { opacity: 0.7 }]}
              >
                <TickerBadge ticker={ticker} size={42} icon={iconOf(h.stock)} />
                <View style={styles.holdingText}>
                  <Text style={styles.holdingName}>{h.symbol ?? 'Stock'}</Text>
                  <Text style={styles.holdingNote}>
                    {formatShares(h.shares, h.decimals)} · {h.squads} {h.squads === 1 ? 'squad' : 'squads'}
                  </Text>
                </View>
                {spark && spark.length > 1 && <Sparkline data={spark} width={54} height={26} fill={false} />}
                <View style={styles.holdingRight}>
                  <Text style={styles.holdingValue}>{localMoneyUnits(h.invested)}</Text>
                  <Text style={styles.holdingNote}>invested</Text>
                </View>
              </Pressable>
            );
          })
        )}
      </ScrollView>
    </View>
  );
}

const PALETTE = ['#B8AE7E', '#2FD574', '#7CC4FF', '#FFB04D', '#C58BFF', '#FF7AC8'];
function allocColor(symbol: string | null) {
  let h = 0;
  for (const c of symbol ?? '?') h = (h * 31 + c.charCodeAt(0)) % PALETTE.length;
  return PALETTE[h]!;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  top: { marginHorizontal: 20, flexDirection: 'row', justifyContent: 'space-between' },
  profile: { marginHorizontal: 20, marginTop: 22, flexDirection: 'row', alignItems: 'center', gap: 14 },
  profileText: { flex: 1, gap: 4 },
  handle: { fontFamily: fonts.extrabold, fontSize: 26, letterSpacing: tracking(-3, 26), color: colors.fg },
  addr: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6 },
  addrText: { fontFamily: fonts.semibold, fontSize: 13, color: colors.mute },
  meta: { marginHorizontal: 20, marginTop: 14, fontFamily: fonts.medium, fontSize: 13.5, color: colors.mute },
  facts: { marginHorizontal: 20, marginTop: 6, fontFamily: fonts.medium, fontSize: 14.5, color: colors.mute },
  factNum: { fontFamily: fonts.bold, color: colors.fg },
  hero: { marginHorizontal: 20, marginTop: 26, gap: 4 },
  heroValue: { fontFamily: fonts.extrabold, fontSize: 52, letterSpacing: tracking(-5, 52), color: colors.fg },
  heroCents: { fontSize: 28, color: colors.mute, letterSpacing: 0 },
  pnlRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  pnlText: { fontFamily: fonts.bold, fontSize: 16 },
  pnlNote: { fontFamily: fonts.medium, fontSize: 13.5, color: colors.mute },
  allocBar: { marginHorizontal: 20, marginTop: 18, height: 6, borderRadius: 3, overflow: 'hidden', flexDirection: 'row', gap: 2 },
  rule: { marginTop: 18, height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.12)' },
  balanceRow: { marginHorizontal: 20, height: 54, flexDirection: 'row', alignItems: 'center', gap: 10 },
  balanceLabel: { fontFamily: fonts.medium, fontSize: 15, color: colors.mute },
  balanceValue: { flex: 1, fontFamily: fonts.bold, fontSize: 16, color: colors.fg },
  addFunds: { fontFamily: fonts.bold, fontSize: 14.5, color: colors.goldSoft },
  actions: { marginHorizontal: 20, marginTop: 14, flexDirection: 'row', gap: 10 },
  deposit: { flex: 1, height: 46, borderRadius: 23, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: colors.goldSoft },
  depositText: { fontFamily: fonts.bold, fontSize: 15, color: colors.ink },
  receive: { flex: 1, height: 46, borderRadius: 23, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)' },
  receiveText: { fontFamily: fonts.bold, fontSize: 15, color: colors.fg },
  h2: { marginHorizontal: 20, marginTop: 30, fontFamily: fonts.extrabold, fontSize: 20, letterSpacing: tracking(-2.5, 20), color: colors.fg },
  note: { marginHorizontal: 20, marginTop: 14, fontFamily: fonts.semibold, fontSize: 14, color: vivid.violet },
  emptyText: { marginHorizontal: 20, marginTop: 16, fontFamily: fonts.medium, fontSize: 14, lineHeight: 14 * 1.4, color: colors.mute },
  holding: { marginHorizontal: 20, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  holdingRule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.08)' },
  holdingText: { flex: 1, gap: 2 },
  holdingName: { fontFamily: fonts.bold, fontSize: 16, color: colors.fg },
  holdingNote: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.mute },
  holdingRight: { alignItems: 'flex-end', gap: 2, minWidth: 70 },
  holdingValue: { fontFamily: fonts.bold, fontSize: 16, color: colors.fg },
});
