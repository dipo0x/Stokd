import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import type { StockFlows } from '@/lib/api';
import { useQuery } from '@/lib/cache';
import { intlTag, useT } from '@/lib/i18n';
import { queries } from '@/lib/queries';
import { colors, fonts, tracking } from '@/theme';

import { ago } from './fmt';

const SHOW = 10;
const shortAddr = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const amount = (n: number) => (n >= 100 ? n.toLocaleString('en-US', { maximumFractionDigits: 2 }) : n >= 1 ? n.toLocaleString('en-US', { maximumFractionDigits: 4 }) : n.toPrecision(3));
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${amount(Math.abs(n))}`;
const toneOf = (n: number | null) => (n == null || n === 0 ? colors.fg : n > 0 ? colors.up : colors.down);

/**
 * Tokens created and redeemed on Base (mints and burns), net change in supply, and the latest of each,
 * opening Basescan. Renders nothing for a token that was never issued. Same content as the website's card.
 */
export function FlowsSection({ address }: { address: string }) {
  const t = useT();
  const f: StockFlows | null = useQuery(queries.stockFlows(address)).data ?? null;
  if (!f || f.supply == null || f.supply <= 0) return null;
  const since = f.since ? new Date(f.since).toLocaleDateString(intlTag(), { month: 'short', day: 'numeric' }) : null;
  const stats: [string, string, string][] = [
    [t('flows.created24h'), f.created24h == null ? '—' : amount(f.created24h), colors.fg],
    [t('flows.redeemed24h'), f.redeemed24h == null ? '—' : amount(f.redeemed24h), colors.fg],
    [t('flows.net24h'), f.supplyChange24h == null ? '—' : signed(f.supplyChange24h), toneOf(f.supplyChange24h)],
    [t('flows.net7d'), f.supplyChange7d == null ? '—' : signed(f.supplyChange7d), toneOf(f.supplyChange7d)],
    [t('flows.supply'), amount(f.supply), colors.fg],
  ];

  return (
    <View style={styles.section}>
      <Text style={styles.h2}>{t('flows.title')}</Text>
      <Text style={styles.note}>{t('flows.intro')}</Text>
      <View style={styles.grid}>
        {stats.map(([label, value, color]) => (
          <View key={label} style={styles.stat}>
            <Text style={styles.label}>{label}</Text>
            <Text style={[styles.value, { color }]} numberOfLines={1} adjustsFontSizeToFit>
              {value}
            </Text>
          </View>
        ))}
      </View>
      {f.recent.length > 0 ? (
        <View>
          {f.recent.slice(0, SHOW).map((r, i) => {
            const created = r.kind === 'created';
            return (
              <Pressable
                key={`${r.txHash}-${i}`}
                accessibilityRole="link"
                accessibilityLabel={t('flows.tx')}
                onPress={() => Linking.openURL(`https://basescan.org/tx/${r.txHash}`)}
                style={styles.row}
              >
                <View style={[styles.badge, { backgroundColor: created ? 'rgba(47,213,116,0.14)' : 'rgba(255,77,79,0.14)' }]}>
                  <Text style={[styles.badgeText, { color: created ? colors.up : colors.down }]} numberOfLines={1}>
                    {t(created ? 'flows.created' : 'flows.redeemed')}
                  </Text>
                </View>
                <View style={styles.mid}>
                  <Text style={styles.amount}>{amount(r.amount)}</Text>
                  <Text style={styles.sub}>{shortAddr(r.wallet)}</Text>
                </View>
                <Text style={styles.sub}>{ago(r.at)}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : (
        since && <Text style={styles.note}>{t('flows.none', { date: since })}</Text>
      )}
      <Text style={styles.fine}>{since ? t('flows.since', { date: since }) : t('flows.notTracked')}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  // Same as the stock page's other sections.
  section: { marginHorizontal: 20, marginTop: 34 },
  h2: { fontFamily: fonts.extrabold, fontSize: 23, letterSpacing: tracking(-2.5, 23), color: colors.fg },
  note: { marginTop: 3, fontFamily: fonts.medium, fontSize: 14, color: colors.mute, marginBottom: 10 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 8 },
  stat: { width: '50%', paddingVertical: 8 },
  label: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.mute },
  value: { fontFamily: fonts.bold, fontSize: 17, marginTop: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.08)' },
  badge: { minWidth: 78, height: 26, paddingHorizontal: 8, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontFamily: fonts.extrabold, fontSize: 11.5, letterSpacing: 0.3 },
  mid: { flex: 1, gap: 1 },
  amount: { fontFamily: fonts.bold, fontSize: 15.5, color: colors.fg },
  sub: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.mute },
  fine: { fontFamily: fonts.medium, fontSize: 12, color: colors.mute, marginTop: 10 },
});
