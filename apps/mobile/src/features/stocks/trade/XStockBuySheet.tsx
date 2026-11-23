import * as Haptics from 'expo-haptics';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassSurface, SHEET_GLASS } from '@/components/Glass';
import { Icon } from '@/components/Icon';
import { PrimaryButton } from '@/components/PrimaryButton';
import { TickerBadge } from '@/features/home/TickerBadge';
import { ReceiptLinks } from '@/features/receipts/ReceiptLinks';
import { fetchXOrders, linkedSolana, linkSolana, recordXOrder, xstockBuy, xstockQuote, type XQuote } from '@/lib/api';
import { ensureCanTrade } from '@/lib/eligibility';
import { useT } from '@/lib/i18n';
import { isUserCancel, sendBaseCalls, signSolanaMessage, solanaAddress, walletAddress } from '@/lib/wallet';
import { colors, fonts, tracking } from '@/theme';

const usd = (n: number | null | undefined, digits = 2) =>
  n == null ? '–' : n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: digits, maximumFractionDigits: digits });
const CHIPS = [10, 25, 50, 100];

export type XStockBuyTarget = {
  mint: string;
  /** The plain ticker, as the page shows it. */
  ticker: string;
  name: string;
  icon: string | null;
  price: number | null;
  /** The xStock's own decimals (null until known): it isn't always the page's token. */
  decimals: number | null;
};

type Done = { baseTx: string; requestId: string; solanaTx: string | null; status: string };

/**
 * Buying a stock that's bought on Solana (a Backed xStock, through Relay). The person pays USDC from their
 * wallet in one payment; the stock is delivered to their own Solana address, made from the same 12 words.
 */
export function XStockBuySheet({ stock, onClose, onBought }: { stock: XStockBuyTarget; onClose: () => void; onBought?: () => void }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const [amount, setAmount] = useState('25');
  // The latest quote answer, tagged with the amount it's for, so a new amount reads as "quoting" at once.
  const [answer, setAnswer] = useState<{ units: string; quote: XQuote | null; error: string | null } | null>(null);
  const [step, setStep] = useState<null | 'link' | 'sign' | 'record'>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const dollars = Number(amount);
  const valid = dollars >= 1 && dollars <= 10_000;
  const units = valid ? String(Math.round(dollars * 1e6)) : null;
  const current = answer && answer.units === units ? answer : null;
  const quote = current?.quote ?? null;
  const quoting = !!units && !done && !current;
  const shares = quote && stock.decimals != null ? Number(quote.amountOut) / 10 ** stock.decimals : null;

  // A fresh quote a moment after the amount stops changing.
  useEffect(() => {
    if (!units || done) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      xstockQuote(stock.mint, units, ctrl.signal)
        .then((q) => setAnswer({ units, quote: q, error: null }))
        .catch((err) => !ctrl.signal.aborted && setAnswer({ units, quote: null, error: err instanceof Error ? err.message : String(err) }));
    }, 400);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [units, stock.mint, done]);

  // After paying, watch for the delivery on Solana.
  const watching = useRef(false);
  const bought = useRef(onBought);
  useLayoutEffect(() => {
    bought.current = onBought;
  });
  useEffect(() => {
    if (!done || done.solanaTx || watching.current) return;
    watching.current = true;
    const timer = setInterval(async () => {
      const order = (await fetchXOrders().catch(() => [])).find((o) => o.requestId === done.requestId);
      if (order && order.status !== 'pending') {
        setDone((d) => (d ? { ...d, solanaTx: order.solanaTx, status: order.status } : d));
        clearInterval(timer);
        bought.current?.();
      }
    }, 4000);
    return () => clearInterval(timer);
  }, [done]);

  const buy = async () => {
    if (!units) return;
    if (!(await ensureCanTrade('xstocks'))) return;
    setError(null);
    try {
      // Where the stock goes: this wallet's Solana address, linked to the account once with a signature.
      setStep('link');
      const mine = await solanaAddress();
      if ((await linkedSolana()) !== mine) {
        const wallet = await walletAddress();
        await linkSolana(mine, await signSolanaMessage(`Stokd: link Solana wallet ${mine} to Base wallet ${wallet.toLowerCase()}`));
      }
      setStep('sign');
      const order = await xstockBuy(stock.mint, units);
      const baseTx = await sendBaseCalls(order.calls);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setStep('record');
      const status = await recordXOrder({ requestId: order.requestId, mint: stock.mint, amountIn: units, amountOut: order.quote.amountOut }).catch(() => null);
      setDone({ baseTx, requestId: order.requestId, solanaTx: status?.solanaTx ?? null, status: status?.status ?? 'pending' });
      onBought?.();
    } catch (err) {
      if (isUserCancel(err)) return;
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setStep(null);
    }
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} />
      <GlassSurface tint={SHEET_GLASS} style={[styles.sheet, { paddingBottom: insets.bottom + 22 }]}>
        <View style={styles.grab} />
        <View style={styles.sheetHead}>
          <TickerBadge ticker={stock.ticker} size={44} icon={stock.icon} />
          <View style={{ flex: 1 }}>
            <Text style={styles.sheetTitle}>{t('xstocks.buy.title', { symbol: stock.ticker })}</Text>
            <Text style={styles.name}>{stock.name} · {usd(stock.price)}</Text>
          </View>
        </View>

        {done ? (
          <View style={styles.done}>
            <Icon name="check" size={28} color={colors.up} strokeWidth={2.4} />
            <Text style={styles.doneTitle}>{done.status === 'success' ? t('xstocks.done.arrived', { symbol: stock.ticker }) : done.status === 'pending' ? t('xstocks.done.paid') : t('xstocks.done.refunded')}</Text>
            <Text style={styles.fineCenter}>{done.status === 'pending' ? t('xstocks.done.wait') : t('xstocks.done.where')}</Text>
            <Pressable onPress={() => Linking.openURL(`https://basescan.org/tx/${done.baseTx}`)} style={styles.proof}>
              <Text style={styles.proofText}>{t('xstocks.proof.base')}</Text>
              <Icon name="arrowRight" size={16} color={colors.mute} />
            </Pressable>
            {done.solanaTx && (
              <Pressable onPress={() => Linking.openURL(`https://solscan.io/tx/${done.solanaTx}`)} style={styles.proof}>
                <Text style={styles.proofText}>{t('xstocks.proof.solana')}</Text>
                <Icon name="arrowRight" size={16} color={colors.mute} />
              </Pressable>
            )}
            <ReceiptLinks order={done} follow />
            <PrimaryButton label={t('xstocks.done.close')} onPress={onClose} style={{ marginTop: 18 }} />
          </View>
        ) : (
          <>
            <View style={styles.amountRow}>
              <Text style={styles.dollar}>$</Text>
              <TextInput
                value={amount}
                onChangeText={(v) => {
                  setError(null);
                  setAmount(v.replace(/[^\d.]/g, ''));
                }}
                keyboardType="decimal-pad"
                style={styles.amount}
                selectionColor={colors.fg}
                maxLength={7}
              />
            </View>
            <View style={styles.chips}>
              {CHIPS.map((c) => (
                <Pressable key={c} onPress={() => { Haptics.selectionAsync(); setError(null); setAmount(String(c)); }} style={[styles.chip, Number(amount) === c && styles.chipOn]}>
                  <Text style={[styles.chipText, Number(amount) === c && styles.chipTextOn]}>${c}</Text>
                </Pressable>
              ))}
            </View>

            <View style={styles.quote}>
              <Line k={t('xstocks.q.get')} v={quoting || !shares ? '…' : `${shares.toLocaleString('en-US', { maximumFractionDigits: 6 })} ${stock.ticker}`} />
              <Line k={t('xstocks.q.worth')} v={quoting || !quote ? '…' : usd(quote.valueOutUsd)} />
              <Line k={t('xstocks.q.cost')} v={quoting || !quote ? '…' : `${quote.costPct ?? '–'}%`} />
            </View>
            {(error ?? current?.error) && <Text style={styles.err}>{error ?? current?.error}</Text>}
            <PrimaryButton
              label={step === 'link' ? t('xstocks.step.link') : step === 'sign' ? t('xstocks.step.sign') : step === 'record' ? t('xstocks.step.record') : t('xstocks.buy.cta', { amount: usd(dollars, dollars % 1 ? 2 : 0) })}
              onPress={buy}
              disabled={!valid || !quote || quoting || step !== null}
              loading={step !== null}
              style={{ marginTop: 16 }}
            />
            <Text style={styles.fineCenter}>{t('xstocks.buy.fine')}</Text>
          </>
        )}
      </GlassSurface>
    </Modal>
  );
}

function Line({ k, v }: { k: string; v: string }) {
  return (
    <View style={styles.line}>
      <Text style={styles.lineK}>{k}</Text>
      {v === '…' ? <ActivityIndicator size="small" color={colors.mute} /> : <Text style={styles.lineV}>{v}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  name: { marginTop: 1, fontFamily: fonts.medium, fontSize: 12.5, color: colors.mute },
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: { paddingHorizontal: 20, paddingTop: 10, borderTopLeftRadius: 32, borderTopRightRadius: 32 },
  grab: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.25)', marginBottom: 14 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  sheetTitle: { fontFamily: fonts.extrabold, fontSize: 22, letterSpacing: tracking(-3, 22), color: colors.fg },
  amountRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 22 },
  dollar: { fontFamily: fonts.bold, fontSize: 40, color: colors.mute },
  amount: { minWidth: 80, fontFamily: fonts.extrabold, fontSize: 52, letterSpacing: tracking(-4, 52), color: colors.fg, textAlign: 'center', fontVariant: ['tabular-nums'] },
  chips: { flexDirection: 'row', justifyContent: 'center', gap: 8, marginTop: 10 },
  chip: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.08)' },
  chipOn: { backgroundColor: colors.pill },
  chipText: { fontFamily: fonts.semibold, fontSize: 14, color: colors.fg },
  chipTextOn: { color: colors.ink },
  quote: { marginTop: 20, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.05)', paddingHorizontal: 14, paddingVertical: 6 },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 9 },
  lineK: { fontFamily: fonts.medium, fontSize: 14, color: colors.mute },
  lineV: { fontFamily: fonts.semibold, fontSize: 14, color: colors.fg, fontVariant: ['tabular-nums'] },
  err: { marginTop: 12, fontFamily: fonts.medium, fontSize: 13.5, color: colors.down },
  fineCenter: { marginTop: 12, textAlign: 'center', fontFamily: fonts.medium, fontSize: 12, lineHeight: 17, color: colors.dim },
  done: { alignItems: 'center', paddingTop: 24 },
  doneTitle: { marginTop: 10, fontFamily: fonts.bold, fontSize: 19, color: colors.fg, textAlign: 'center' },
  proof: { marginTop: 12, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 11, borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.08)' },
  proofText: { fontFamily: fonts.semibold, fontSize: 14, color: colors.fg },
});
