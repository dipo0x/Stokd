import { useEffect, useState } from 'react';
import { AppState, Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { fetchTrades, type StockTrade } from '@/lib/api';
import { t as tr, useT } from '@/lib/i18n';
import { colors, fonts } from '@/theme';

const EVERY_MS = 6_000;
const SHOW = 12;

const ago = (iso: string, now: number) => {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 60) return tr('stocks.ago.s', { n: s });
  if (s < 3600) return tr('stocks.ago.m', { n: Math.floor(s / 60) });
  if (s < 86400) return tr('stocks.ago.h', { n: Math.floor(s / 3600) });
  return tr('stocks.ago.d', { n: Math.floor(s / 86400) });
};
const shortAddr = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const usd = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const shares = (n: number) => (n >= 100 ? n.toFixed(0) : n >= 1 ? n.toFixed(2) : n.toFixed(4));

/** A live tape of every buy and sell of this stock on Base, by anyone, newest first. */
export function LiveTrades({ address }: { address: string }) {
  const t = useT();
  const [trades, setTrades] = useState<StockTrade[] | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (AppState.currentState !== 'active') return;
      try {
        const r = await fetchTrades(address);
        if (alive) setTrades(r.trades);
      } catch {
        if (alive) setTrades((prev) => prev ?? []);
      }
    };
    void load();
    const poll = setInterval(load, EVERY_MS);
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      alive = false;
      clearInterval(poll);
      clearInterval(clock);
    };
  }, [address]);

  if (trades === null) return <Text style={styles.empty}>{t('stocks.trades.loading')}</Text>;
  if (trades.length === 0) return <Text style={styles.empty}>{t('stocks.trades.none')}</Text>;

  return (
    <View>
      {trades.slice(0, SHOW).map((trade) => {
        const buy = trade.side === 'buy';
        const tone = buy ? colors.up : colors.down;
        return (
          <Pressable key={trade.tx + trade.time + trade.usd} accessibilityRole="link" onPress={() => Linking.openURL(`https://basescan.org/tx/${trade.tx}`)} style={styles.row}>
            <View style={[styles.badge, { backgroundColor: buy ? 'rgba(47,213,116,0.14)' : 'rgba(255,77,79,0.14)' }]}>
              <Text style={[styles.badgeText, { color: tone }]}>{buy ? t('stocks.trades.buy') : t('stocks.trades.sell')}</Text>
            </View>
            <View style={styles.mid}>
              <Text style={styles.amount}>{usd(trade.usd)}</Text>
              <Text style={styles.sub}>
                {trade.price
                  ? t('stocks.trades.sharesAt', { n: shares(trade.shares), price: usd(trade.price) })
                  : t('stocks.trades.shares', { n: shares(trade.shares) })}
              </Text>
            </View>
            <View style={styles.end}>
              <Text style={styles.who}>{shortAddr(trade.trader)}</Text>
              <Text style={styles.sub}>{ago(trade.time, now)}</Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  empty: { fontFamily: fonts.medium, fontSize: 14, color: colors.mute },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.08)' },
  badge: { width: 48, height: 26, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontFamily: fonts.extrabold, fontSize: 11.5, letterSpacing: 0.6 },
  mid: { flex: 1, gap: 1 },
  amount: { fontFamily: fonts.bold, fontSize: 15.5, color: colors.fg },
  sub: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.mute },
  end: { alignItems: 'flex-end', gap: 1 },
  who: { fontFamily: fonts.medium, fontSize: 13, color: colors.body },
});
