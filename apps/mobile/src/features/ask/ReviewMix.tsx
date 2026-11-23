import * as Haptics from 'expo-haptics';
import * as WebBrowser from 'expo-web-browser';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassIconButton } from '@/components/GlassIconButton';
import { Icon } from '@/components/Icon';
import { TickerBadge } from '@/features/home/TickerBadge';
import { fromUnits, tokenAmount, toUnits, USDC_DECIMALS } from '@/features/stocks/trade/units';
import { ApiError, fetchSwapCalls, fetchSwapQuote, fetchWallet, type Mix, type SwapQuote } from '@/lib/api';
import { useQuery } from '@/lib/cache';
import { ensureCanTrade } from '@/lib/eligibility';
import { t as tr, useT } from '@/lib/i18n';
import { queries } from '@/lib/queries';
import { isUserCancel, sendBaseCalls } from '@/lib/wallet';
import { colors, fonts, tracking } from '@/theme';

type LineState = { quote: SwapQuote | null; error: string | null };
type Phase = 'review' | 'sending' | 'done';

const MIN_LINE_USD = 1;

/** Every line of the mix priced live, the total, then one approval that buys them all in turn. */
export function ReviewMix({ mix, iconOf, onClose }: { mix: Mix | null; iconOf: (a: string) => string | null; onClose: () => void }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const stocks = useQuery(queries.stocks()).data ?? null;
  const [lines, setLines] = useState<Record<string, LineState>>({});
  const [usdc, setUsdc] = useState<bigint | null>(null);
  const [phase, setPhase] = useState<Phase>('review');
  const [problem, setProblem] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [sent, setSent] = useState(0);

  const amounts = (mix?.lines ?? []).map((l) => ({ ...l, units: toUnits(((mix!.budgetUsd * l.pct) / 100).toFixed(2), USDC_DECIMALS) }));
  const total = amounts.reduce((a, l) => a + l.units, 0n);
  const tooSmall = amounts.filter((l) => fromUnits(l.units, USDC_DECIMALS) < MIN_LINE_USD);

  // A new mix starts over (reset while rendering, so the old mix's state never shows with it).
  const [shownMix, setShownMix] = useState(mix);
  if (mix !== shownMix) {
    setShownMix(mix);
    if (mix) {
      setPhase('review');
      setProblem(null);
      setProgress(0);
      setSent(0);
      setLines({});
      setUsdc(null);
    }
  }

  useEffect(() => {
    if (!mix) return;
    const ctl = new AbortController();
    fetchWallet()
      .then((w) => !ctl.signal.aborted && setUsdc(BigInt(w.usdc)))
      .catch(() => {});
    for (const l of amounts) {
      fetchSwapQuote(l.address, 'buy', l.units.toString(), ctl.signal)
        .then((quote) => !ctl.signal.aborted && setLines((s) => ({ ...s, [l.address]: { quote, error: null } })))
        .catch((err) => {
          if (ctl.signal.aborted) return;
          setLines((s) => ({ ...s, [l.address]: { quote: null, error: err instanceof ApiError ? err.message : tr('ask.review.noPrice') } }));
        });
    }
    return () => ctl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mix]);

  if (!mix) return null;

  const decimalsOf = (address: string) => stocks?.find((s) => s.address.toLowerCase() === address.toLowerCase())?.decimals ?? 18;
  const quoted = amounts.every((l) => lines[l.address]?.quote);
  const failed = amounts.some((l) => lines[l.address]?.error);
  const short = usdc !== null && total > usdc;
  const gas = amounts.reduce((a, l) => a + (lines[l.address]?.quote?.gasUsd ?? 0), 0);

  const approve = async () => {
    if (!(await ensureCanTrade('base'))) return;
    setProblem(null);
    setPhase('sending');
    try {
      // Fresh calls for every line, checked by the swap guard, then sent one after another from the wallet.
      const batches = [];
      for (const l of amounts) batches.push((await fetchSwapCalls(l.address, 'buy', l.units.toString())).calls);
      for (let i = 0; i < batches.length; i++) {
        setProgress(i);
        await sendBaseCalls(batches[i]!);
        setSent(i + 1);
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setPhase('done');
    } catch (err) {
      setPhase('review');
      if (isUserCancel(err)) return;
      setProblem(err instanceof ApiError ? err.message : err instanceof Error ? err.message : tr('ask.review.failed'));
    }
  };

  const busy = phase === 'sending';
  const label = tooSmall.length
    ? t('ask.review.underMin')
    : short
      ? t('ask.review.addMoney')
      : failed
        ? t('ask.review.stockNoPrice')
        : !quoted
          ? t('ask.review.gettingPrices')
          : t(amounts.length === 1 ? 'ask.review.approve.one' : 'ask.review.approve.other', { count: amounts.length, amount: `$${fromUnits(total, USDC_DECIMALS).toFixed(2)}` });
  const can = !busy && !tooSmall.length && !failed && (short || quoted);

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={busy ? undefined : onClose}>
      <View style={[styles.sheet, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 14 }]}>
        {phase === 'done' ? (
          <View style={styles.done}>
            <View style={styles.doneBadge}>
              <Icon name="check" size={34} color={colors.ink} strokeWidth={2.6} />
            </View>
            <Text style={styles.doneTitle}>{t('ask.review.boughtOf', { sent, total: amounts.length })}</Text>
            <Text style={styles.doneNote}>{t('ask.review.doneNote', { title: mix.title })}</Text>
            <Text onPress={() => WebBrowser.openBrowserAsync('https://basescan.org/')} style={styles.link}>
              {t('ask.review.basescan')}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                onClose();
                router.dismissAll();
                router.replace('/portfolio');
              }}
              style={({ pressed }) => [styles.cta, pressed && { opacity: 0.85 }]}
            >
              <Text style={styles.ctaText}>{t('ask.review.seePortfolio')}</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <View style={styles.head}>
              <View style={{ flex: 1 }}>
                <Text style={styles.kicker}>{t('ask.review.kicker')}</Text>
                <Text style={styles.title}>{mix.title}</Text>
              </View>
              <GlassIconButton icon="close" size={38} accessibilityLabel={t('common.close')} onPress={busy ? () => {} : onClose} />
            </View>

            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 16 }} showsVerticalScrollIndicator={false}>
              <View style={styles.card}>
                {amounts.map((l, i) => {
                  const st = lines[l.address];
                  const out = st?.quote ? tokenAmount(fromUnits(st.quote.amountOut, decimalsOf(l.address))) : null;
                  const sending = busy && progress === i;
                  const didSend = i < sent;
                  return (
                    <View key={l.address} style={[styles.row, i < amounts.length - 1 && styles.rowRule]}>
                      <TickerBadge ticker={l.symbol} size={40} icon={iconOf(l.address)} />
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={styles.sym}>{l.symbol}</Text>
                        <Text style={styles.sub} numberOfLines={1}>
                          {didSend ? t('ask.review.bought') : sending ? t('ask.review.confirm') : st?.error ? st.error : out ? `≈ ${out} ${l.symbol}` : t('ask.review.pricing')}
                        </Text>
                      </View>
                      {sending ? (
                        <ActivityIndicator size="small" color={colors.mute} />
                      ) : didSend ? (
                        <Icon name="check" size={18} color={colors.up} strokeWidth={2.6} />
                      ) : (
                        <Text style={styles.usd}>${fromUnits(l.units, USDC_DECIMALS).toFixed(2)}</Text>
                      )}
                    </View>
                  );
                })}
              </View>

              <View style={styles.totals}>
                <Row k={t('ask.review.total')} v={`$${fromUnits(total, USDC_DECIMALS).toFixed(2)}`} strong />
                <Row k={t('ask.review.fees')} v={quoted ? (gas > 0 ? `≈ $${gas.toFixed(2)}` : t('ask.review.covered')) : '…'} />
                <Row k={t('ask.review.yourUsdc')} v={usdc === null ? '…' : `$${fromUnits(usdc, USDC_DECIMALS).toFixed(2)}`} tone={short ? colors.down : undefined} />
              </View>

              <Text style={styles.fine}>
                {t(amounts.length === 1 ? 'ask.review.fine.one' : 'ask.review.fine.other', { count: amounts.length })}
              </Text>
              {problem && <Text style={styles.problem}>{problem}</Text>}
            </ScrollView>

            <Pressable
              accessibilityRole="button"
              disabled={!can}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                if (short) {
                  onClose();
                  router.push('/add-money');
                } else void approve();
              }}
              style={({ pressed }) => [styles.cta, !can && { opacity: 0.4 }, pressed && { opacity: 0.85 }]}
            >
              {busy ? <ActivityIndicator color={colors.ink} /> : <Text style={styles.ctaText}>{label}</Text>}
            </Pressable>
          </>
        )}
      </View>
    </Modal>
  );
}

function Row({ k, v, strong, tone }: { k: string; v: string; strong?: boolean; tone?: string }) {
  return (
    <View style={styles.tRow}>
      <Text style={styles.tKey}>{k}</Text>
      <Text style={[styles.tVal, strong && { fontFamily: fonts.extrabold, color: colors.fg }, tone ? { color: tone } : null]}>{v}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1, paddingHorizontal: 20, backgroundColor: colors.bg },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 18 },
  kicker: { fontFamily: fonts.bold, fontSize: 11, letterSpacing: tracking(12, 11), color: colors.mute },
  title: { marginTop: 2, fontFamily: fonts.extrabold, fontSize: 22, letterSpacing: tracking(-2, 22), color: colors.fg },

  card: { borderRadius: 24, paddingHorizontal: 16, backgroundColor: 'rgba(255,255,255,0.055)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.07)' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 },
  rowRule: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.08)' },
  sym: { fontFamily: fonts.extrabold, fontSize: 16, letterSpacing: tracking(-1, 16), color: colors.fg },
  sub: { fontFamily: fonts.medium, fontSize: 13, color: colors.mute, fontVariant: ['tabular-nums'] },
  usd: { fontFamily: fonts.bold, fontSize: 15, color: colors.fg, fontVariant: ['tabular-nums'] },

  totals: { marginTop: 18, paddingHorizontal: 4, gap: 10 },
  tRow: { flexDirection: 'row', justifyContent: 'space-between' },
  tKey: { fontFamily: fonts.medium, fontSize: 14.5, color: colors.mute },
  tVal: { fontFamily: fonts.bold, fontSize: 14.5, color: colors.subtle, fontVariant: ['tabular-nums'] },
  fine: { marginTop: 18, paddingHorizontal: 4, fontFamily: fonts.medium, fontSize: 12.5, lineHeight: 18, color: colors.dim },
  problem: { marginTop: 12, paddingHorizontal: 4, fontFamily: fonts.medium, fontSize: 14, color: colors.down },

  cta: { marginTop: 8, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.pill },
  ctaText: { fontFamily: fonts.bold, fontSize: 16, letterSpacing: tracking(-0.5, 16), color: colors.ink },

  done: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: 12 },
  doneBadge: { width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.up, marginBottom: 6 },
  doneTitle: { fontFamily: fonts.extrabold, fontSize: 26, letterSpacing: tracking(-2.5, 26), color: colors.fg },
  doneNote: { textAlign: 'center', fontFamily: fonts.medium, fontSize: 15, lineHeight: 22, color: colors.mute },
  link: { marginTop: 4, fontFamily: fonts.semibold, fontSize: 14, color: colors.goldSoft },
});
