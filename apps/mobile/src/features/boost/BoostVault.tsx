import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { formatShares } from '@/features/home/numbers';
import { TickerBadge } from '@/features/home/TickerBadge';
import type { BoostGrant } from '@/lib/api';
import { colors, fonts, tracking } from '@/theme';

import { timeLeft } from './format';

const GOLD = '#FFC857';

const WEEK = 7 * 24 * 3600 * 1000;
type Tab = 'locked' | 'week' | 'all';
const TABS: { key: Tab; label: string }[] = [
  { key: 'locked', label: 'Locked' },
  { key: 'week', label: 'This week' },
  { key: 'all', label: 'History' },
];

/** Every boost you've had: still locked (with the countdown), earned this week, and the full history. Hidden when there are none. */
export function BoostVault({ boosts }: { boosts: BoostGrant[] }) {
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
      <Text style={styles.h2}>Boost vault</Text>
      <Text style={styles.sub}>
        {locked.length > 0
          ? 'Bonus stock unlocks after seven days. Sell before then and it goes to your squadmates.'
          : `${vested} unlocked${lost ? `, ${lost} given up` : ''}`}
      </Text>
      <View style={styles.tabs}>
        {TABS.map((t) => (
          <Pressable
            key={t.key}
            accessibilityRole="button"
            onPress={() => {
              Haptics.selectionAsync();
              setTab(t.key);
            }}
            style={[styles.tab, tab === t.key && styles.tabOn]}
          >
            <Text style={[styles.tabText, { color: tab === t.key ? colors.fg : colors.mute }]}>{t.label}</Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.list}>
        {shown.length === 0 && <Text style={styles.sub}>{tab === 'locked' ? 'Nothing locked right now.' : 'No boosts in this period.'}</Text>}
        {shown.map((b) => {
          const ticker = (b.symbol ?? '?').replace(/c$/, '');
          const state = b.status === 'locked' ? null : b.status === 'vested' ? 'Unlocked' : 'Given up';
          return (
            <View key={`${b.poolId}-${b.squadId}`} style={[styles.row, state && styles.rowDone]}>
              <TickerBadge ticker={ticker} size={44} icon={b.icon} />
              <View style={styles.text}>
                <Text style={styles.amount}>
                  +{formatShares(b.stockAmount, b.decimals)} {ticker}
                </Text>
                <Text style={styles.meta}>
                  Squad #{b.squadId} · {new Date(earnedAt(b)).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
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
