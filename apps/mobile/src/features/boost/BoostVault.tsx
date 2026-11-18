import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { formatShares } from '@/features/home/numbers';
import { TickerBadge } from '@/features/home/TickerBadge';
import type { BoostGrant } from '@/lib/api';
import { intlTag, useT, type Key } from '@/lib/i18n';
import { colors, fonts, tracking } from '@/theme';

import { timeLeft } from './format';

const GOLD = '#FFC857';

const WEEK = 7 * 24 * 3600 * 1000;
type Tab = 'locked' | 'week' | 'all';
const TABS: { key: Tab; label: Key }[] = [
  { key: 'locked', label: 'boost.vault.tab.locked' },
  { key: 'week', label: 'boost.vault.tab.week' },
  { key: 'all', label: 'boost.vault.tab.all' },
];

/** Every boost you've had: still locked (with the countdown), earned this week, and the full history. Hidden when there are none. */
export function BoostVault({ boosts }: { boosts: BoostGrant[] }) {
  const t = useT();
  const [tab, setTab] = useState<Tab>('locked');
  if (boosts.length === 0) return null;

  // Boosts unlock seven days after they are earned, so that is when each one was earned.
  const earnedAt = (b: BoostGrant) => new Date(b.vestsAt).getTime() - WEEK;
  const locked = boosts.filter((b) => b.status === 'locked');
  const vested = boosts.filter((b) => b.status === 'vested').length;
  const lost = boosts.filter((b) => b.status === 'forfeited').length;
  const shown = (tab === 'locked' ? locked : tab === 'week' ? boosts.filter((b) => earnedAt(b) > Date.now() - WEEK) : boosts)
    .slice()
    .sort((x, y) => earnedAt(y) - earnedAt(x));

  return (
    <View>
      <Text style={styles.h2}>{t('boost.vault.title')}</Text>
      <Text style={styles.sub}>
        {locked.length > 0
          ? t('boost.vault.lockedNote')
          : lost
            ? t('boost.vault.summaryLost', { vested, lost })
            : t('boost.vault.summary', { vested })}
      </Text>
      <View style={styles.tabs}>
        {TABS.map((tb) => (
          <Pressable
            key={tb.key}
            accessibilityRole="button"
            onPress={() => {
              Haptics.selectionAsync();
              setTab(tb.key);
            }}
            style={[styles.tab, tab === tb.key && styles.tabOn]}
          >
            <Text style={[styles.tabText, { color: tab === tb.key ? colors.fg : colors.mute }]}>{t(tb.label)}</Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.list}>
        {shown.length === 0 && <Text style={styles.sub}>{tab === 'locked' ? t('boost.vault.emptyLocked') : t('boost.vault.emptyPeriod')}</Text>}
        {shown.map((b) => {
          const ticker = (b.symbol ?? '?').replace(/c$/, '');
          const state = b.status === 'locked' ? null : b.status === 'vested' ? t('boost.vault.unlocked') : t('boost.vault.givenUp');
          return (
            <View key={`${b.poolId}-${b.squadId}`} style={[styles.row, state && styles.rowDone]}>
              <TickerBadge ticker={ticker} size={44} icon={b.icon} />
              <View style={styles.text}>
                <Text style={styles.amount}>
                  +{formatShares(b.stockAmount, b.decimals)} {ticker}
                </Text>
                <Text style={styles.meta}>
                  {t('boost.vault.meta', { id: b.squadId, date: new Date(earnedAt(b)).toLocaleDateString(intlTag(), { month: 'short', day: 'numeric' }) })}
                </Text>
              </View>
              {state ? (
                <Text style={[styles.state, { color: b.status === 'vested' ? colors.up : colors.mute }]}>{state}</Text>
              ) : (
                <View style={styles.clock}>
                  <Icon name="clock" size={14} color={GOLD} />
                  <Text style={styles.clockText}>{timeLeft(b.vestsAt)}</Text>
                </View>
              )}
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  h2: { marginHorizontal: 20, marginTop: 30, fontFamily: fonts.extrabold, fontSize: 25, letterSpacing: tracking(-3, 25), color: colors.fg },
  sub: { marginHorizontal: 20, marginTop: 3, fontFamily: fonts.medium, fontSize: 14, lineHeight: 14 * 1.4, color: colors.mute },
  list: { marginHorizontal: 20, marginTop: 12, gap: 8 },
  row: {
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 22,
    backgroundImage: 'linear-gradient(110deg, rgba(255,200,87,0.2), rgba(255,200,87,0.04) 80%)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,200,87,0.35)',
  },
  rowDone: { backgroundImage: 'none', backgroundColor: colors.card, borderColor: 'rgba(255,255,255,0.08)' },
  tabs: { marginHorizontal: 20, marginTop: 12, flexDirection: 'row', gap: 8 },
  tab: { paddingHorizontal: 14, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 16 },
  tabOn: { backgroundColor: 'rgba(255,255,255,0.09)' },
  tabText: { fontFamily: fonts.bold, fontSize: 13.5 },
  state: { fontFamily: fonts.bold, fontSize: 13.5 },
  text: { flex: 1, gap: 2 },
  amount: { fontFamily: fonts.extrabold, fontSize: 17, color: colors.fg },
  meta: { fontFamily: fonts.medium, fontSize: 13, color: colors.mute },
  clock: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, height: 28, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.3)' },
  clockText: { fontFamily: fonts.bold, fontSize: 13, color: GOLD },
});
