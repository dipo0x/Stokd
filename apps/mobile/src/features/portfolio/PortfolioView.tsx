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
import { Sparkline } from '@/features/home/Sparkline';
import { HistoryChart, HistoryControls, type ChartMode } from '@/features/portfolio/PortfolioHistory';
import { OptionSheet } from '@/components/OptionSheet';
import { BaseLogo } from '@/features/activity/BaseLogo';
import { setViewNetwork, useCash } from '@/lib/network';
import type { HistoryRange } from '@/lib/api';
import { TickerBadge } from '@/features/home/TickerBadge';
import { useStocks } from '@/features/stocks/useStocks';
import { useQuery } from '@/lib/cache';
import { useT, type Key } from '@/lib/i18n';
import { localMoney, localMoneyUnits, useCurrency } from '@/lib/currency';
import { queries } from '@/lib/queries';
import { colors, fonts, tracking, vivid } from '@/theme';

type Props = {
  handle: string;
  /** Your own portfolio: sits in the tab bar, so no back button and a settings gear instead. */
  own?: boolean;
};

export function PortfolioView({ handle, own }: Props) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const portfolio = useQuery(queries.portfolio(handle));
  const data = portfolio.data ?? null;
  // Someone else's private portfolio: the server sent no money, so none is drawn or asked for.
  const hidden = !!data?.private && !own;
  const boosts = useQuery(data?.user.address && !hidden ? queries.walletBoosts(data.user.address) : null);
  // Your own page also lists every stock token actually in the wallet (direct buys and transfers too).
  const wallet = useQuery(own && data?.user.address ? queries.positions(data.user.address) : null);
  const walletPositions = wallet.data?.positions ?? [];
  const error = !!portfolio.error;
  const load = portfolio.refresh;
  const [refreshing, setRefreshing] = useState(false);
  const [copied, setCopied] = useState(false);
  const perf = data?.performance ?? null;
  useCurrency();
  const money = localMoney;
  const avatar = data?.user.avatar;
  // Your own page counts the cash in your wallet too, on whichever network Settings shows.
  const { network, cash } = useCash();
  const cashUsd = own && cash != null ? Number(cash) / 1e6 : 0;
  const held = perf ? Number(perf.value) / 1e6 : data ? Number(data.invested) / 1e6 : 0;
  const headline = held + cashUsd;
  const [whole, cents] = money(headline).split('.');
  const totalInvested = data ? Number(data.invested) : 0;

  const [mode, setMode] = useState<ChartMode>('pnl');
  const [range, setRange] = useState<HistoryRange>('all');
  const [pickNetwork, setPickNetwork] = useState(false);
  const points = useQuery(data?.user.handle && !hidden ? queries.portfolioHistory(data.user.handle, range) : null).data ?? null;
  const series = useMemo(() => (points ?? []).map((p) => (mode === 'value' ? p.value : p.value - p.invested)), [points, mode]);
  // The move over the chosen range; all time falls back to the server's P&L before any history exists.
  const rangeLabel = t(RANGE_LABEL[range]);
  const change =
    series.length > 1 ? series[series.length - 1]! - series[0]! : range === 'all' && perf ? Number(perf.pnl) / 1e6 : null;
  const { stocks } = useStocks();
  const iconOf = useStockIcons();
  const sparkOf = useMemo(() => new Map((stocks ?? []).map((st) => [st.address.toLowerCase(), st.price?.spark ?? null])), [stocks]);
  const holdings = data?.holdings ?? [];
  const totalSquads = holdings.reduce((n, h) => n + h.squads, 0);
  const bottom = own ? 32 : insets.bottom + 40;

  const up = (change ?? 0) >= 0;
  // The count is drawn dimmer than the heading, so split the heading around it.
  const [positionsBefore, positionsAfter = ''] = t('portfolio.positions').split('{count}');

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
              await Promise.all([load(), own ? wallet.refresh() : null]);
              setRefreshing(false);
            }}
          />
        }
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: bottom }}
      >
        <View style={styles.top}>
          {own ? (
            <GlassIconButton icon="settings" accessibilityLabel={t('portfolio.settings')} onPress={() => router.push('/settings')} />
          ) : (
            <GlassIconButton icon="chevronLeft" accessibilityLabel={t('common.back')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))} />
          )}
          {own && (
            <Pressable accessibilityRole="button" accessibilityLabel={t('portfolio.network')} onPress={() => setPickNetwork(true)} style={styles.netPill}>
              <BaseLogo size={24} />
              <Text style={styles.netText}>{network === 'testnet' ? t('portfolio.testnet') : 'Base'}</Text>
              <Icon name="chevronDown" size={13} color={colors.mute} strokeWidth={2.2} />
            </Pressable>
          )}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {own && <GlassIconButton icon="clock" accessibilityLabel={t('portfolio.activity')} onPress={() => router.push('/activity')} />}
            {!hidden && (
              <GlassIconButton icon="share" accessibilityLabel={t('portfolio.share')} onPress={() => router.push({ pathname: '/share/[handle]', params: { handle } })} />
            )}
          </View>
        </View>

        <View style={styles.profile}>
          <Person avatar={avatar} size={68} />
          <View style={styles.profileText}>
            <Text style={styles.handle} numberOfLines={1}>@{handle}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('portfolio.copyAddress')}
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
              <Icon name={copied ? 'check' : 'copy'} size={14} color={copied ? vivid.mint : colors.mute} />
            </Pressable>
            <Text style={styles.facts} numberOfLines={1}>
              {!hidden && (
                <>
                  <Fact text={t(totalSquads === 1 ? 'portfolio.facts.squads.one' : 'portfolio.facts.squads.other')} count={totalSquads} />
                  {'   '}
                  <Fact text={t(holdings.length === 1 ? 'portfolio.facts.stocks.one' : 'portfolio.facts.stocks.other')} count={holdings.length} />
                  {'   '}
                </>
              )}
              {data ? t('portfolio.since', { date: memberSince(data.user.joinedAt) }) : ''}
            </Text>
            {own && data?.private && <Text style={styles.facts}>{t('portfolio.privateOwn')}</Text>}
          </View>
        </View>
        <View style={[styles.rule, { marginHorizontal: 20, marginTop: 22 }]} />

        {hidden ? (
          <Text style={[styles.emptyText, { marginTop: 28 }]}>{t('portfolio.private')}</Text>
        ) : (
          <>
            <View style={styles.hero}>
              <Text style={styles.heroValue}>
                {whole}
                <Text style={styles.heroCents}>.{cents}</Text>
              </Text>
              <View style={styles.pnlRow}>
                {change !== null && (
                  <Text style={[styles.pnlText, { color: up ? colors.up : colors.down }]}>
                    {up ? '+' : '−'}
                    {money(Math.abs(change))}
                  </Text>
                )}
                <Text style={styles.pnlNote}>{t('portfolio.pnlNote', { mode: mode === 'pnl' ? t('portfolio.pnl') : t('portfolio.balance'), range: rangeLabel })}</Text>
              </View>
            </View>

            <View style={{ marginTop: 18 }}>
              <HistoryChart series={series} />
            </View>
            <HistoryControls mode={mode} onMode={setMode} range={range} onRange={setRange} />

            {holdings.length > 1 && totalInvested > 0 && (
              <View style={styles.allocBar}>
                {holdings.map((h) => (
                  <View key={h.stock} style={{ flex: Math.max(Number(h.invested), 1), backgroundColor: allocColor(h.symbol) }} />
                ))}
              </View>
            )}
          </>
        )}

        {own && (
          <View style={styles.cashRow}>
            <View style={styles.usdc}>
              <Icon name="dollar" size={20} color={colors.ink} strokeWidth={2.4} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.cashTitle}>{t('portfolio.available')}</Text>
              <Text style={styles.cashNote}>{t('portfolio.inWallet', { amount: cash != null ? localMoneyUnits(cash) : '…' })}</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel={t('portfolio.addMoney')} onPress={() => router.push('/add-money')} style={({ pressed }) => [styles.square, pressed && { opacity: 0.7 }]}>
              <Icon name="plus" size={20} color={colors.fg} strokeWidth={2.2} />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={t('portfolio.receive')} onPress={() => router.push('/add-money/receive')} style={({ pressed }) => [styles.square, pressed && { opacity: 0.7 }]}>
              <Icon name="qr" size={19} color={colors.fg} strokeWidth={2} />
            </Pressable>
          </View>
        )}

        {!hidden && (
          <>
            <BoostVault boosts={boosts.data?.boosts ?? []} />

            <Text style={styles.h2}>
              {positionsBefore}
              <Text style={{ color: colors.mute }}>{t('portfolio.positions.count', { count: holdings.length })}</Text>
              {positionsAfter}
            </Text>
            {error && !data ? (
              <Text accessibilityRole="button" onPress={load} style={styles.note}>
                {t('portfolio.loadFail')}
              </Text>
            ) : holdings.length === 0 ? (
              <Text style={styles.emptyText}>{data ? t('portfolio.empty') : t('common.loading')}</Text>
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
                      <Text style={styles.holdingName}>{h.symbol ?? t('home.stockFallback')}</Text>
                      <Text style={styles.holdingNote}>
                        {t(h.squads === 1 ? 'portfolio.holding.one' : 'portfolio.holding.other', { shares: formatShares(h.shares, h.decimals), count: h.squads })}
                      </Text>
                    </View>
                    {spark && spark.length > 1 && <Sparkline data={spark} width={54} height={26} fill={false} />}
                    <View style={styles.holdingRight}>
                      <Text style={styles.holdingValue}>{localMoneyUnits(h.invested)}</Text>
                      <Text style={styles.holdingNote}>{t('portfolio.invested')}</Text>
                    </View>
                  </Pressable>
                );
              })
            )}
          </>
        )}

        {own && (
          <>
            <Text style={styles.h2}>{t('portfolio.wallet.title')}</Text>
            {walletPositions.length === 0 ? (
              <Text style={styles.emptyText}>{wallet.data ? t('portfolio.wallet.empty') : wallet.error ? t('portfolio.loadFail') : t('common.loading')}</Text>
            ) : (
              walletPositions.map((w, i) => {
                const gain = w.unrealized;
                return (
                  <Pressable
                    key={w.address}
                    accessibilityRole="button"
                    onPress={() => router.push({ pathname: '/stock/[address]', params: { address: w.address } })}
                    style={({ pressed }) => [styles.holding, i > 0 && styles.holdingRule, pressed && { opacity: 0.7 }]}
                  >
                    <TickerBadge ticker={w.symbol} size={42} icon={w.icon ?? iconOf(w.address)} />
                    <View style={styles.holdingText}>
                      <Text style={styles.holdingName}>{w.symbol}</Text>
                      <Text style={styles.holdingNote} numberOfLines={1}>
                        {w.price != null
                          ? t('portfolio.wallet.line', { shares: w.shares.toLocaleString('en-US', { maximumFractionDigits: 4 }), price: money(w.price) })
                          : t('portfolio.wallet.noPrice')}
                        {w.avgBuy != null ? ` · ${t('portfolio.wallet.avg', { price: money(w.avgBuy) })}` : ''}
                      </Text>
                    </View>
                    <View style={styles.holdingRight}>
                      <Text style={styles.holdingValue}>{w.value != null ? money(w.value) : '–'}</Text>
                      {gain != null && (
                        <Text style={[styles.holdingNote, { color: gain >= 0 ? colors.up : colors.down }]}>
                          {gain >= 0 ? '+' : '−'}
                          {money(Math.abs(gain))}
                        </Text>
                      )}
                    </View>
                  </Pressable>
                );
              })
            )}
            {walletPositions.length > 0 && <Text style={styles.footnote}>{t('portfolio.wallet.sub')}</Text>}
          </>
        )}
      </ScrollView>
      {own && (
        <OptionSheet
          visible={pickNetwork}
          title={t('portfolio.network')}
          options={[
            { id: 'mainnet', label: 'Base' },
            { id: 'testnet', label: t('portfolio.network.testnet') },
          ]}
          selected={network}
          onSelect={(id) => setViewNetwork(id as 'mainnet' | 'testnet')}
          onClose={() => setPickNetwork(false)}
        />
      )}
    </View>
  );
}

const RANGE_LABEL: Record<HistoryRange, Key> = {
  '24h': 'portfolio.range.24h',
  '7d': 'portfolio.range.7d',
  '30d': 'portfolio.range.30d',
  all: 'portfolio.range.allTime',
};

/** "3 squads" with the number in bold; `text` holds a {count} placeholder. */
function Fact({ text, count }: { text: string; count: number }) {
  const [before, after = ''] = text.split('{count}');
  return (
    <>
      {before}
      <Text style={styles.factNum}>{count}</Text>
      {after}
    </>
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
  top: { marginHorizontal: 20, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  netPill: { height: 46, paddingLeft: 11, paddingRight: 14, borderRadius: 23, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(255,255,255,0.07)' },
  netText: { fontFamily: fonts.bold, fontSize: 14.5, color: colors.fg },
  profile: { marginHorizontal: 20, marginTop: 26, flexDirection: 'row', alignItems: 'center', gap: 16 },
  profileText: { flex: 1, gap: 5 },
  handle: { fontFamily: fonts.extrabold, fontSize: 26, letterSpacing: tracking(-3, 26), color: colors.fg },
  addr: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6 },
  addrText: { fontFamily: fonts.semibold, fontSize: 13, color: colors.mute },
  facts: { fontFamily: fonts.medium, fontSize: 13.5, color: colors.mute },
  factNum: { fontFamily: fonts.bold, color: colors.fg },
  hero: { marginHorizontal: 20, marginTop: 24, gap: 6 },
  heroValue: { fontFamily: fonts.extrabold, fontSize: 52, letterSpacing: tracking(-5, 52), color: colors.fg },
  heroCents: { fontSize: 28, color: colors.mute, letterSpacing: 0 },
  pnlRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  pnlText: { fontFamily: fonts.bold, fontSize: 16 },
  pnlNote: { fontFamily: fonts.medium, fontSize: 13.5, color: colors.mute },
  allocBar: { marginHorizontal: 20, marginTop: 18, height: 6, borderRadius: 3, overflow: 'hidden', flexDirection: 'row', gap: 2 },
  cashRow: { marginHorizontal: 20, marginTop: 28, flexDirection: 'row', alignItems: 'center', gap: 12 },
  usdc: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.goldSoft },
  cashTitle: { fontFamily: fonts.bold, fontSize: 17, letterSpacing: tracking(-0.8, 17), color: colors.fg },
  cashNote: { fontFamily: fonts.medium, fontSize: 13.5, color: colors.mute },
  square: { width: 48, height: 48, borderRadius: 15, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', backgroundColor: 'rgba(255,255,255,0.03)' },
  rule: { marginTop: 18, height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.12)' },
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
  footnote: { marginHorizontal: 20, marginTop: 10, fontFamily: fonts.medium, fontSize: 12.5, lineHeight: 18, color: colors.dim },
});
