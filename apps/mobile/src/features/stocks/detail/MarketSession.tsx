import { StyleSheet, Text, View } from 'react-native';

import type { MarketSession } from '@/lib/api';
import { intlTag, useT, type Key } from '@/lib/i18n';
import { colors, fonts, vivid } from '@/theme';

import { useMarketSession } from '../trade/useBuying';

const LABEL: Record<MarketSession, Key> = {
  regular: 'stocks.session.regular',
  pre: 'stocks.session.pre',
  after: 'stocks.session.after',
  overnight: 'stocks.session.overnight',
  weekend: 'stocks.session.weekend',
  holiday: 'stocks.session.holiday',
};

const tone = (s: MarketSession) => (s === 'regular' ? colors.up : s === 'pre' || s === 'after' ? vivid.amber : colors.mute);

/** A small chip by the ticker: is the US market open, in extended hours, or shut for the night, weekend or a holiday. */
export function MarketSessionChip() {
  const t = useT();
  const m = useMarketSession();
  if (!m) return null;
  const c = tone(m.session);
  return (
    <View style={[styles.chip, { backgroundColor: `${c}1F` }]} accessibilityLabel={`${t('stocks.session.title')}: ${t(LABEL[m.session])}`}>
      <View style={[styles.dot, { backgroundColor: c }]} />
      <Text style={[styles.chipText, { color: c }]}>{t(LABEL[m.session])}</Text>
    </View>
  );
}

/**
 * Under the price, outside regular hours: the shares behind the token aren't trading (or trade thinly), so the
 * token market is the only price there is, and it can move when regular hours open.
 */
export function MarketSessionNote() {
  const t = useT();
  const m = useMarketSession();
  if (!m || m.session === 'regular') return null;
  const when = m.opensAt ? new Date(m.opensAt).toLocaleString(intlTag(), { weekday: 'long', hour: 'numeric', minute: '2-digit' }) : null;
  const extended = m.session === 'pre' || m.session === 'after';
  const text = extended
    ? t(when ? 'stocks.session.noteExtended' : 'stocks.session.noteExtendedNoTime', { when: when ?? '' })
    : t(when ? 'stocks.session.noteClosed' : 'stocks.session.noteClosedNoTime', { when: when ?? '' });
  return <Text style={[styles.note, !extended && styles.shut]}>{text}</Text>;
}

const styles = StyleSheet.create({
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 20, paddingHorizontal: 8, borderRadius: 10 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  chipText: { fontFamily: fonts.semibold, fontSize: 11.5 },
  note: { marginTop: 6, fontFamily: fonts.medium, fontSize: 12.5, lineHeight: 18, color: colors.mute },
  shut: { paddingLeft: 9, borderLeftWidth: 2, borderLeftColor: vivid.amber },
});
