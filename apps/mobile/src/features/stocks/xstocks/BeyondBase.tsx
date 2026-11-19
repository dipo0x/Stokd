import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Linking, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassSurface, SHEET_GLASS } from '@/components/Glass';
import { Icon } from '@/components/Icon';
import { PrimaryButton } from '@/components/PrimaryButton';
import { fetchXOrders, linkedSolana, linkSolana, recordXOrder, xstockBuy, xstockQuote, type XQuote, type XStock } from '@/lib/api';
import { useQuery } from '@/lib/cache';
import { useT } from '@/lib/i18n';
import { queries } from '@/lib/queries';
import { isUserCancel, sendBaseCalls, signSolanaMessage, solanaAddress, walletAddress } from '@/lib/wallet';
import { colors, fonts, tracking } from '@/theme';

const usd = (n: number | null | undefined, digits = 2) =>
  n == null ? '–' : n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: digits, maximumFractionDigits: digits });
const pct = (n: number | null | undefined) => (n == null ? '' : `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`);
const CHIPS = [10, 25, 50, 100];

/**
 * "Beyond Base": US stocks Base doesn't have yet, bought from Base. The person pays USDC on Base; Relay buys
 * the stock (a Backed xStock) and delivers it to their own Solana address, made from the same 12 words.
 */
export function BeyondBase() {
  const t = useT();
  const list = useQuery(queries.xstocks());
  const [open, setOpen] = useState<XStock | null>(null);
  const stocks = list.data ?? [];
  if (stocks.length === 0) return null;
  return (
    <View style={styles.section}>
      <View style={styles.head}>
        <Text style={styles.title}>{t('xstocks.title')}</Text>
        <Text style={styles.sub}>{t('xstocks.sub')}</Text>
      </View>
      <View style={styles.card}>
        {stocks.map((s, i) => (
          <Pressable key={s.mint} onPress={() => { Haptics.selectionAsync(); setOpen(s); }} style={[styles.row, i > 0 && styles.rowLine]}>
            {s.logo ? <Image source={{ uri: s.logo }} style={styles.logo} /> : <View style={styles.logo} />}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.sym}>{s.symbol}</Text>
              <Text style={styles.name} numberOfLines={1}>{s.name}</Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={styles.price}>{usd(s.price)}</Text>
              <Text style={[styles.change, { color: (s.change24hPct ?? 0) >= 0 ? colors.up : colors.down }]}>{pct(s.change24hPct)}</Text>
            </View>
          </Pressable>
        ))}
      </View>
      <Text style={styles.fine}>{t('xstocks.fine')}</Text>
      {open && <BuySheet stock={open} onClose={() => setOpen(null)} />}
    </View>
  );
}

type Done = { baseTx: string; requestId: string; solanaTx: string | null; status: string };

function BuySheet({ stock, onClose }: { stock: XStock; onClose: () => void }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const [amount, setAmount] = useState('25');
  const [quote, setQuote] = useState<XQuote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [step, setStep] = useState<null | 'link' | 'sign' | 'record'>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const dollars = Number(amount);
  const valid = dollars >= 1 && dollars <= 10_000;
  const units = valid ? String(Math.round(dollars * 1e6)) : null;
  const shares = quote ? Number(quote.amountOut) / 10 ** stock.decimals : null;

  // A fresh quote a moment after the amount stops changing.
  useEffect(() => {
    if (!units || done) return;
    const ctrl = new AbortController();
    setQuoting(true);
    setError(null);
    const timer = setTimeout(() => {
      xstockQuote(stock.mint, units, ctrl.signal)
        .then(setQuote)
        .catch((err) => !ctrl.signal.aborted && setError(err instanceof Error ? err.message : String(err)))
        .finally(() => !ctrl.signal.aborted && setQuoting(false));
    }, 400);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [units, stock.mint, done]);

  // After paying, watch for the delivery on Solana.
  const watching = useRef(false);
  useEffect(() => {
    if (!done || done.solanaTx || watching.current) return;
    watching.current = true;
    const timer = setInterval(async () => {
      const order = (await fetchXOrders().catch(() => [])).find((o) => o.requestId === done.requestId);
      if (order && order.status !== 'pending') {
        setDone((d) => (d ? { ...d, solanaTx: order.solanaTx, status: order.status } : d));
        clearInterval(timer);
      }
    }, 4000);
    return () => clearInterval(timer);
  }, [done]);

  const buy = async () => {
    if (!units) return;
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
          {stock.logo ? <Image source={{ uri: stock.logo }} style={styles.bigLogo} /> : null}
          <View style={{ flex: 1 }}>
            <Text style={styles.sheetTitle}>{t('xstocks.buy.title', { symbol: stock.symbol })}</Text>
            <Text style={styles.name}>{stock.name} · {usd(stock.price)}</Text>
          </View>
        </View>

        {done ? (
          <View style={styles.done}>
            <Icon name="check" size={28} color={colors.up} strokeWidth={2.4} />
            <Text style={styles.doneTitle}>{done.status === 'success' ? t('xstocks.done.arrived', { symbol: stock.symbol }) : done.status === 'pending' ? t('xstocks.done.paid') : t('xstocks.done.refunded')}</Text>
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
            <PrimaryButton label={t('xstocks.done.close')} onPress={onClose} style={{ marginTop: 18 }} />
          </View>
        ) : (
          <>
            <View style={styles.amountRow}>
              <Text style={styles.dollar}>$</Text>
              <TextInput
                value={amount}
                onChangeText={(v) => setAmount(v.replace(/[^\d.]/g, ''))}
                keyboardType="decimal-pad"
                style={styles.amount}
                selectionColor={colors.fg}
                maxLength={7}
              />
            </View>
            <View style={styles.chips}>
              {CHIPS.map((c) => (
                <Pressable key={c} onPress={() => { Haptics.selectionAsync(); setAmount(String(c)); }} style={[styles.chip, Number(amount) === c && styles.chipOn]}>
                  <Text style={[styles.chipText, Number(amount) === c && styles.chipTextOn]}>${c}</Text>
                </Pressable>
              ))}
            </View>

            <View style={styles.quote}>
              <Line k={t('xstocks.q.get')} v={quoting || !shares ? '…' : `${shares.toLocaleString('en-US', { maximumFractionDigits: 6 })} ${stock.symbol}`} />
              <Line k={t('xstocks.q.worth')} v={quoting || !quote ? '…' : usd(quote.valueOutUsd)} />
              <Line k={t('xstocks.q.cost')} v={quoting || !quote ? '…' : `${quote.costPct ?? '–'}%`} />
              <Line k={t('xstocks.q.where')} v={t('xstocks.q.solana')} />
            </View>
            {error && <Text style={styles.err}>{error}</Text>}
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
  section: { marginHorizontal: 20, marginTop: 22, marginBottom: 6 },
  head: { marginBottom: 10 },
  title: { fontFamily: fonts.bold, fontSize: 19, letterSpacing: tracking(-2, 19), color: colors.fg },
  sub: { marginTop: 2, fontFamily: fonts.medium, fontSize: 13, color: colors.mute },
  card: { borderRadius: 20, backgroundColor: colors.card, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  rowLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.08)' },
  logo: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.card2 },
  sym: { fontFamily: fonts.bold, fontSize: 15, color: colors.fg },
  name: { marginTop: 1, fontFamily: fonts.medium, fontSize: 12.5, color: colors.mute },
  price: { fontFamily: fonts.semibold, fontSize: 15, color: colors.fg, fontVariant: ['tabular-nums'] },
  change: { marginTop: 1, fontFamily: fonts.semibold, fontSize: 12.5, fontVariant: ['tabular-nums'] },
  fine: { marginTop: 8, fontFamily: fonts.medium, fontSize: 12, lineHeight: 17, color: colors.dim },
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: { paddingHorizontal: 20, paddingTop: 10, borderTopLeftRadius: 32, borderTopRightRadius: 32 },
  grab: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.25)', marginBottom: 14 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  bigLogo: { width: 44, height: 44, borderRadius: 22 },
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
