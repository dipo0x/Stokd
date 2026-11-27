import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassSurface, SHEET_GLASS } from '@/components/Glass';
import { Icon } from '@/components/Icon';
import { PrimaryButton } from '@/components/PrimaryButton';
import { TickerBadge } from '@/features/home/TickerBadge';
import { ReceiptLinks } from '@/features/receipts/ReceiptLinks';
import {
  equivalentBuy,
  equivalentQuote,
  fetchEquivalentOrder,
  linkedSolana,
  linkSolana,
  ondoReturn,
  ondoSwap,
  recordEquivalentOrder,
  resumeTime,
  startOndo,
  submitOndoReturn,
  submitOndoSwap,
  type Equivalent,
  type EquivalentOrder,
  type EquivalentQuote,
  type TradeRoute,
} from '@/lib/api';
import { ensureCanTrade } from '@/lib/eligibility';
import { useT, type Key } from '@/lib/i18n';
import { isUserCancel, sendBaseCalls, signSolanaMessage, signSolanaTransaction, solanaAddress, walletAddress } from '@/lib/wallet';
import { colors, fonts, tracking } from '@/theme';

import { useBuying } from './useBuying';

import type { XStockBuyTarget } from './XStockBuySheet';

const usd = (n: number | null | undefined, digits = 2) =>
  n == null ? '–' : n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: digits, maximumFractionDigits: digits });
const CHIPS = [10, 25, 50, 100];
const SOURCE: Record<string, Key> = {
  chainlink: 'eq.source.chainlink',
  nasdaq: 'eq.source.nasdaq',
  pool: 'eq.source.pool',
  jupiter: 'eq.source.jupiter',
  relay: 'eq.source.relay',
};
const MOVING = ['bridging', 'swapping', 'returning'];

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Links this wallet's Solana address to the account (once), and returns it. Where every equivalent is delivered. */
async function ensureLinked() {
  const mine = await solanaAddress();
  if ((await linkedSolana()) !== mine) {
    const wallet = await walletAddress();
    await linkSolana(mine, await signSolanaMessage(`Stokd: link Solana wallet ${mine} to Base wallet ${wallet.toLowerCase()}`));
  }
  return mine;
}

/** "Ondo ADBEon on Solana, 1:1 backed": the token is another issuer's, and says so everywhere it's bought. */
export function EquivalentLabel({ e, center }: { e: Pick<Equivalent, 'issuerName' | 'symbol'>; center?: boolean }) {
  const t = useT();
  return (
    <View style={[styles.labelRow, center && { justifyContent: 'center' }]}>
      <Text style={styles.labelText} numberOfLines={1}>
        {t('eq.label', { issuer: e.issuerName, symbol: e.symbol })}
      </Text>
    </View>
  );
}

/**
 * Buying a stock as another issuer's 1:1 backed token on Solana, paid in USDC on Base.
 *   Relay route (xStocks, Backpack): one payment; Relay delivers the token to this wallet's Solana address.
 *   Ondo route: the payment moves USDC to this wallet's Solana address, then this phone approves a Jupiter
 *   order for exactly that USDC, signed with the Solana key from the same 12 words. With `resume`, the sheet
 *   opens straight on an existing Ondo order (one started on the website, or from a notification).
 */
export function EquivalentBuySheet({
  stock,
  equivalent: e,
  resume,
  onClose,
  onBought,
}: {
  stock: XStockBuyTarget;
  equivalent: Equivalent;
  resume?: string | null;
  onClose: () => void;
  onBought?: () => void;
}) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const ondo = e.route === 'ondo';
  const [amount, setAmount] = useState('25');
  const [answer, setAnswer] = useState<{ units: string; quote: EquivalentQuote | null; error: string | null } | null>(null);
  const [step, setStep] = useState<null | 'link' | 'sign' | 'record'>(null);
  const [error, setError] = useState<string | null>(null);
  // Relay route: the order after paying. Ondo route: the order, followed through its stages.
  const [relayDone, setRelayDone] = useState<{ baseTx: string; requestId: string; solanaTx: string | null; status: string } | null>(null);
  const [orderId, setOrderId] = useState<string | null>(resume ?? null);
  const dollars = Number(amount);
  const valid = dollars >= 1 && dollars <= 10_000;
  const units = valid ? String(Math.round(dollars * 1e6)) : null;
  const current = answer && answer.units === units ? answer : null;
  const quote = current?.quote ?? null;
  const closed = ondo && !e.tradingOpen;
  // Buying is paused for every stock at once: don't price an order that can't be placed.
  const buyingNow = useBuying();
  const quoting = !!units && !relayDone && !orderId && !closed && !buyingNow.paused && !current;
  const paused = buyingNow.paused || !!quote?.buyingPaused;
  const shares = quote ? Number(quote.amountOut) / 10 ** e.decimals : null;

  useEffect(() => {
    if (!units || relayDone || orderId || closed || buyingNow.paused) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      equivalentQuote(e.mint, units, ctrl.signal)
        .then((q) => setAnswer({ units, quote: q, error: null }))
        .catch((err) => !ctrl.signal.aborted && setAnswer({ units, quote: null, error: message(err) }));
    }, 400);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [units, e.mint, relayDone, orderId, closed, buyingNow.paused]);

  // Relay route: follow the delivery.
  useEffect(() => {
    if (!relayDone || relayDone.status !== 'pending') return;
    const timer = setInterval(async () => {
      const o = await fetchEquivalentOrder(relayDone.requestId).catch(() => null);
      if (o && o.status !== 'pending') {
        setRelayDone((d) => (d ? { ...d, solanaTx: o.solanaTx, status: o.status } : d));
        onBought?.();
      }
    }, 4000);
    return () => clearInterval(timer);
  }, [relayDone, onBought]);

  const buy = async () => {
    if (!units) return;
    if (!(await ensureCanTrade(e.issuer as TradeRoute))) return;
    setError(null);
    try {
      setStep('link');
      await ensureLinked();
      setStep('sign');
      if (ondo) {
        const started = await startOndo(e.mint, units);
        await sendBaseCalls(started.calls);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        setOrderId(started.requestId);
      } else {
        const order = await equivalentBuy(e.mint, units);
        const baseTx = await sendBaseCalls(order.calls);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        setStep('record');
        const status = await recordEquivalentOrder({ requestId: order.requestId, mint: e.mint, amountIn: units, amountOut: order.quote.amountOut }).catch(() => null);
        setRelayDone({ baseTx, requestId: order.requestId, solanaTx: status?.solanaTx ?? null, status: status?.status ?? 'pending' });
      }
      onBought?.();
    } catch (err) {
      if (!isUserCancel(err)) setError(message(err));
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
            <EquivalentLabel e={e} />
          </View>
        </View>

        {orderId ? (
          <OndoOrderView requestId={orderId} e={e} onClose={onClose} onBought={onBought} />
        ) : relayDone ? (
          <View style={styles.done}>
            <Icon name="check" size={28} color={colors.up} strokeWidth={2.4} />
            <Text style={styles.doneTitle}>
              {relayDone.status === 'success' ? t('xstocks.done.arrived', { symbol: e.symbol }) : relayDone.status === 'pending' ? t('xstocks.done.paid') : t('xstocks.done.refunded')}
            </Text>
            <Text style={styles.fineCenter}>{relayDone.status === 'pending' ? t('xstocks.done.wait') : t('xstocks.done.where')}</Text>
            <ReceiptLinks order={relayDone} follow />
            <PrimaryButton label={t('xstocks.done.close')} onPress={onClose} style={{ marginTop: 18 }} />
          </View>
        ) : (
          <>
            <Text style={styles.note}>{t('eq.notCoinbase', { issuer: e.issuerName, ticker: stock.ticker })}</Text>
            {ondo && <Text style={styles.note}>{t('eq.twoSteps')}</Text>}
            {closed ? (
              <View style={styles.closed}>
                <Icon name="clock" size={18} color={colors.mute} />
                <Text style={styles.closedText}>
                  {e.opensAt
                    ? `${t('eq.closed', { issuer: e.issuerName })} ${t('eq.opensAt', { time: new Date(e.opensAt).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' }) })}`
                    : t('eq.paused')}
                </Text>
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
                    <Pressable
                      key={c}
                      onPress={() => {
                        Haptics.selectionAsync();
                        setError(null);
                        setAmount(String(c));
                      }}
                      style={[styles.chip, Number(amount) === c && styles.chipOn]}
                    >
                      <Text style={[styles.chipText, Number(amount) === c && styles.chipTextOn]}>${c}</Text>
                    </Pressable>
                  ))}
                </View>
                <View style={styles.quote}>
                  <Line k={t('xstocks.q.get')} v={shares == null ? (quoting ? '…' : '—') : `${shares.toLocaleString('en-US', { maximumFractionDigits: 6 })} ${e.symbol}`} />
                  <Line k={t('xstocks.q.worth')} v={!quote ? (quoting ? '…' : '—') : usd(quote.valueOutUsd)} />
                  <Line k={t('xstocks.q.cost')} v={!quote ? (quoting ? '…' : '—') : `${quote.costPct ?? '–'}%`} />
                </View>
                {e.referenceSource && SOURCE[e.referenceSource] && <Text style={styles.fineCenter}>{t('eq.pricedVs', { source: t(SOURCE[e.referenceSource]!) })}</Text>}
                {paused ? (
                  <Text style={styles.fineCenter}>{t('stocks.trade.buyingPaused', { when: resumeTime(quote?.buyingResumesAt ?? buyingNow.resumesAt) })}</Text>
                ) : (
                  quote?.marketClosed && <Text style={styles.fineCenter}>{t('stocks.trade.marketClosed')}</Text>
                )}
              </>
            )}
            {(error ?? current?.error) && <Text style={styles.err}>{error ?? current?.error}</Text>}
            <PrimaryButton
              label={
                step === 'link'
                  ? t('xstocks.step.link')
                  : step === 'sign'
                    ? t(ondo ? 'eq.step.bridge' : 'xstocks.step.sign')
                    : step === 'record'
                      ? t('xstocks.step.record')
                      : paused
                        ? t('stocks.trade.buyingPausedButton')
                        : t('xstocks.buy.cta', { amount: usd(dollars, dollars % 1 ? 2 : 0) })
              }
              onPress={buy}
              disabled={closed || paused || !valid || !quote || quoting || step !== null}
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

/** An Ondo order, from the bridge to the stock: approves the Solana step here, or brings the USDC back. */
function OndoOrderView({ requestId, e, onClose, onBought }: { requestId: string; e: Equivalent; onClose: () => void; onBought?: () => void }) {
  const t = useT();
  const [order, setOrder] = useState<EquivalentOrder | null>(null);
  const [busy, setBusy] = useState<null | 'approve' | 'return'>(null);
  const [error, setError] = useState<string | null>(null);
  const bought = useRef(onBought);
  useLayoutEffect(() => {
    bought.current = onBought;
  });

  const load = useCallback(async () => {
    const o = await fetchEquivalentOrder(requestId);
    setOrder(o);
    if (o.stage === 'done') bought.current?.();
    return o;
  }, [requestId]);

  useEffect(() => {
    let live = true;
    fetchEquivalentOrder(requestId).then(
      (o) => {
        if (!live) return;
        setOrder(o);
        if (o.stage === 'done') bought.current?.();
      },
      (err) => live && setError(message(err)),
    );
    return () => {
      live = false;
    };
  }, [requestId]);
  // Follow the order while something else is moving it (the bridge, Jupiter, the return).
  const stage = order?.stage ?? null;
  useEffect(() => {
    if (!stage || !MOVING.includes(stage)) return;
    const timer = setInterval(() => void load().catch(() => {}), 4000);
    return () => clearInterval(timer);
  }, [stage, load]);

  const mineOrSay = async (o: EquivalentOrder) => {
    if (o.recipient && o.recipient !== (await solanaAddress())) {
      setError(t('eq.otherWallet'));
      return false;
    }
    return true;
  };

  const approve = async () => {
    if (!order || !(await ensureCanTrade('ondo')) || !(await mineOrSay(order))) return;
    setBusy('approve');
    setError(null);
    try {
      // RFQ prices live for seconds: fetch, sign and send straight away; one quiet retry if it expired anyway.
      for (let attempt = 0; attempt < 2; attempt++) {
        const swap = await ondoSwap(requestId);
        const signed = await signSolanaTransaction(swap.transaction);
        const res = await submitOndoSwap(requestId, signed, swap.jupiterRequestId);
        setOrder(res.order);
        if (res.outcome === 'done') {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          bought.current?.();
          return;
        }
        if (res.outcome === 'failed') return;
      }
      setError(t('eq.expired'));
    } catch (err) {
      setError(message(err));
      await load().catch(() => {});
    } finally {
      setBusy(null);
    }
  };

  const bringBack = async () => {
    if (!order || !(await mineOrSay(order))) return;
    setBusy('return');
    setError(null);
    try {
      const r = await ondoReturn(requestId);
      const signed = await signSolanaTransaction(r.transaction);
      setOrder(await submitOndoReturn(requestId, signed));
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(null);
    }
  };

  if (!order) {
    return <View style={styles.done}>{error ? <Text style={styles.err}>{error}</Text> : <ActivityIndicator color={colors.mute} />}</View>;
  }

  const unpaid = order.stage === 'failed' && order.error?.code === 'unpaid';
  const canSign = (order.stage === 'awaiting_signature' || order.stage === 'failed') && !unpaid && !order.error?.code.startsWith('bridge_');
  const title =
    order.stage === 'bridging'
      ? t('eq.stage.bridging')
      : order.stage === 'awaiting_signature'
        ? t('eq.stage.ready')
        : order.stage === 'swapping'
          ? t('eq.stage.swapping', { symbol: e.symbol })
          : order.stage === 'done'
            ? t('xstocks.done.arrived', { symbol: e.symbol })
            : order.stage === 'returning'
              ? t('eq.stage.returning')
              : order.stage === 'returned'
                ? t('eq.stage.returned')
                : unpaid
                  ? t('eq.stage.unpaid')
                  : order.error?.code.startsWith('bridge_')
                    ? t('xstocks.done.refunded')
                    : t('eq.stage.failed');
  const note =
    order.stage === 'bridging'
      ? t('eq.stage.bridgingNote')
      : order.stage === 'awaiting_signature'
        ? t('eq.stage.readyNote', { symbol: e.symbol })
        : order.stage === 'failed' && canSign
          ? t('eq.stage.failedNote')
          : order.stage === 'done'
            ? t('xstocks.done.where')
            : null;
  const icon = order.stage === 'done' || order.stage === 'returned' ? 'check' : order.stage === 'failed' ? 'undo' : 'clock';

  return (
    <View style={styles.done}>
      {MOVING.includes(order.stage ?? '') ? <ActivityIndicator color={colors.mute} /> : <Icon name={icon} size={28} color={order.stage === 'done' ? colors.up : colors.mute} strokeWidth={2.2} />}
      <Text style={styles.doneTitle}>{title}</Text>
      {note && <Text style={styles.fineCenter}>{note}</Text>}
      {error && <Text style={styles.err}>{error}</Text>}

      {order.stage === 'done' ? (
        <ReceiptLinks order={{ ...order, jupiter: { signature: order.solanaTx ?? undefined } }} follow />
      ) : (
        <>
          {order.baseTx && <Proof label={t('xstocks.proof.base')} url={`https://basescan.org/tx/${order.baseTx}`} />}
          {order.bridgeTx && <Proof label={t('eq.proof.bridge')} url={`https://solscan.io/tx/${order.bridgeTx}`} />}
        </>
      )}

      {canSign && (
        <>
          <PrimaryButton
            label={busy === 'approve' ? t('eq.approving') : order.stage === 'failed' ? t('eq.tryAgain') : t('eq.approve')}
            onPress={approve}
            disabled={busy !== null || !e.tradingOpen}
            loading={busy === 'approve'}
            style={{ marginTop: 18, alignSelf: 'stretch' }}
          />
          {!e.tradingOpen && <Text style={styles.fineCenter}>{e.opensAt ? t('eq.opensAt', { time: new Date(e.opensAt).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' }) }) : t('eq.paused')}</Text>}
          <Pressable onPress={bringBack} disabled={busy !== null} style={styles.secondary} accessibilityRole="button">
            {busy === 'return' ? <ActivityIndicator size="small" color={colors.fg} /> : <Text style={styles.secondaryText}>{t('eq.bringBack')}</Text>}
          </Pressable>
        </>
      )}
      {!canSign && !MOVING.includes(order.stage ?? '') && <PrimaryButton label={t('xstocks.done.close')} onPress={onClose} style={{ marginTop: 18, alignSelf: 'stretch' }} />}
    </View>
  );
}

function Proof({ label, url }: { label: string; url: string }) {
  return (
    <Pressable onPress={() => Linking.openURL(url)} style={styles.proof} accessibilityRole="link">
      <Text style={styles.proofText}>{label}</Text>
      <Icon name="arrowRight" size={16} color={colors.mute} />
    </Pressable>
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
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: { paddingHorizontal: 20, paddingTop: 10, borderTopLeftRadius: 32, borderTopRightRadius: 32 },
  grab: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.25)', marginBottom: 14 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  sheetTitle: { fontFamily: fonts.extrabold, fontSize: 22, letterSpacing: tracking(-3, 22), color: colors.fg },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  labelText: { flexShrink: 1, fontFamily: fonts.semibold, fontSize: 12.5, color: colors.mute },
  note: { marginTop: 12, fontFamily: fonts.medium, fontSize: 13, lineHeight: 18, color: colors.mute },
  closed: { marginTop: 18, flexDirection: 'row', gap: 10, alignItems: 'flex-start', padding: 14, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.05)' },
  closedText: { flex: 1, fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, color: colors.fg },
  amountRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 18 },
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
  err: { marginTop: 12, fontFamily: fonts.medium, fontSize: 13.5, color: colors.down, textAlign: 'center' },
  fineCenter: { marginTop: 12, textAlign: 'center', fontFamily: fonts.medium, fontSize: 12, lineHeight: 17, color: colors.dim },
  done: { alignItems: 'center', paddingTop: 24 },
  doneTitle: { marginTop: 10, fontFamily: fonts.bold, fontSize: 19, color: colors.fg, textAlign: 'center' },
  proof: { marginTop: 12, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 11, borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.08)' },
  proofText: { fontFamily: fonts.semibold, fontSize: 14, color: colors.fg },
  secondary: { marginTop: 10, alignSelf: 'stretch', alignItems: 'center', paddingVertical: 14, borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.08)' },
  secondaryText: { fontFamily: fonts.semibold, fontSize: 15, color: colors.fg },
});
