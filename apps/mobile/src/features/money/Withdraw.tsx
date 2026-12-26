import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { encodeFunctionData, erc20Abi, getAddress, isAddress } from 'viem';

import { Icon } from '@/components/Icon';
import { PrimaryButton } from '@/components/PrimaryButton';
import { ScreenHeader } from '@/components/ScreenHeader';
import { dollars } from '@/features/home/numbers';
import { useQuery } from '@/lib/cache';
import { t as tr, useT } from '@/lib/i18n';
import { queries } from '@/lib/queries';
import { unlockWithBiometrics } from '@/lib/unlock';
import { isUserCancel, sendBaseCalls, walletAddress } from '@/lib/wallet';
import { colors, fonts, tracking } from '@/theme';

import { addressRisk, grouped, rememberSent, sentBefore } from './addressCheck';

/** USDC on Base mainnet. A withdrawal always leaves from the real wallet, whatever network squads run on. */
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';

/** Dollars as typed ("12", "12.5", "1,000.25") to USDC base units, or null when it isn't an amount. */
export function toUnits(text: string): bigint | null {
  const v = text.replace(/[,\s$]/g, '');
  if (!/^\d+(\.\d{0,6})?$/.test(v) && !/^\.\d{1,6}$/.test(v)) return null;
  const [whole = '0', frac = ''] = v.split('.');
  return BigInt(whole || '0') * 1_000_000n + BigInt((frac + '000000').slice(0, 6));
}

const plain = (units: bigint) => (Number(units) / 1e6).toFixed(6).replace(/\.?0+$/, '');
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/** Asks with two buttons; resolves true for `yes`. A destructive `yes` is drawn in red and is never the default. */
const ask = (title: string, body: string, yes: string, destructive = false) =>
  new Promise<boolean>((resolve) =>
    Alert.alert(title, body, [
      { text: tr('common.cancel'), style: 'cancel', onPress: () => resolve(false) },
      { text: yes, style: destructive ? 'destructive' : 'default', onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) }),
  );

/**
 * Withdraw: send USDC from the wallet on this phone to any address on Base (an exchange, another wallet).
 * Amount, address, a plain warning that transfers can't be undone, then Face ID. It's an ordinary USDC
 * transfer from your own wallet; Stokd never holds or relays the money.
 *
 * Against address poisoning (addressCheck.ts): the confirmation shows the whole address in groups of four, a first
 * withdrawal to an address says so, and one that only looks like an address used before is stopped with a warning.
 */
export function Withdraw() {
  const t = useT();
  const insets = useSafeAreaInsets();
  const balance = useQuery(queries.balance());
  const [me, setMe] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    walletAddress().then(setMe, () => setMe(null));
  }, []);

  const have = balance.data != null ? BigInt(balance.data as string) : null;
  const units = toUnits(amount);
  const dest = to.trim();
  const goodTo = isAddress(dest, { strict: false });
  const self = goodTo && !!me && dest.toLowerCase() === me.toLowerCase();
  const over = units !== null && have !== null && units > have;
  const ready = !busy && !!me && units !== null && units > 0n && !over && goodTo && !self;
  const addressNote = dest && !goodTo ? t('withdraw.badAddress') : self ? t('withdraw.self') : null;

  const paste = async () => {
    const text = (await Clipboard.getStringAsync().catch(() => '')).trim();
    if (text) setTo(text);
  };

  const confirm = async () => {
    if (!ready || units === null) return;
    const recipient = getAddress(dest);
    const risk = addressRisk(recipient, await sentBefore());
    if (risk.kind === 'lookalike') {
      const anyway = await ask(tr('withdraw.lookalikeTitle'), tr('withdraw.lookalikeBody', { like: grouped(getAddress(risk.like)) }), tr('withdraw.lookalikeSend'), true);
      if (!anyway) return;
    }
    // One last look before Face ID, at every character, because a transfer can't be pulled back.
    const body = tr('withdraw.checkBody', { amount: dollars(units.toString()), to: grouped(recipient) }) + (risk.kind === 'known' ? '' : `\n\n${tr('withdraw.checkNew')}`);
    const ok = await ask(tr('withdraw.checkTitle'), body, tr('withdraw.confirm'));
    if (!ok || !(await unlockWithBiometrics())) return;
    setBusy(true);
    try {
      await sendBaseCalls([{ to: USDC, data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [recipient, units] }) }]);
      await rememberSent(recipient);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      void balance.refresh();
      Alert.alert(tr('withdraw.doneTitle'), tr('withdraw.doneBody', { amount: dollars(units.toString()), to: short(recipient) }));
      router.back();
    } catch (err) {
      if (!isUserCancel(err)) Alert.alert(tr('withdraw.failTitle'), err instanceof Error ? err.message : tr('withdraw.failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScreenHeader title={t('withdraw.title')} />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Text style={styles.label}>{t('withdraw.amount')}</Text>
        <View style={styles.amountRow}>
          <Text style={[styles.dollar, !amount && styles.placeholder]}>$</Text>
          <TextInput
            value={amount}
            onChangeText={setAmount}
            placeholder="0"
            placeholderTextColor={colors.dim}
            keyboardType="decimal-pad"
            style={[styles.amount, over && { color: colors.down }]}
            accessibilityLabel={t('withdraw.amount')}
          />
          <Pressable style={styles.chip} disabled={!have} onPress={() => have && setAmount(plain(have))} hitSlop={8}>
            <Text style={styles.chipText}>{t('withdraw.max')}</Text>
          </Pressable>
        </View>
        <Text style={[styles.hint, over && styles.bad]}>
          {have === null ? ' ' : t(over ? 'withdraw.over' : 'withdraw.have', { amount: dollars(have.toString()) })}
        </Text>

        <Text style={[styles.label, { marginTop: 28 }]}>{t('withdraw.to')}</Text>
        <View style={[styles.field, !!addressNote && styles.fieldBad]}>
          <TextInput
            value={to}
            onChangeText={setTo}
            placeholder="0x…"
            placeholderTextColor={colors.dim}
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            style={styles.input}
            accessibilityLabel={t('withdraw.to')}
          />
          <Pressable style={styles.chip} onPress={paste} hitSlop={8} accessibilityLabel={t('withdraw.paste')}>
            <Icon name="paste" size={15} color={colors.fg} strokeWidth={1.8} />
            <Text style={styles.chipText}>{t('withdraw.paste')}</Text>
          </Pressable>
        </View>
        <Text style={[styles.hint, !!addressNote && styles.bad]}>{addressNote ?? t('withdraw.toHint')}</Text>

        <View style={styles.lines}>
          <Line label={t('withdraw.network')} value="Base" />
          <Line label={t('withdraw.fee')} value={t('withdraw.feeValue')} last />
        </View>
        <Text style={styles.warn}>{t('withdraw.warn')}</Text>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
        <PrimaryButton
          label={units && units > 0n && !over ? t('withdraw.confirmAmount', { amount: dollars(units.toString()) }) : t('withdraw.confirm')}
          layout="center"
          leading={<Icon name="faceId" size={22} color={colors.ink} strokeWidth={1.8} />}
          disabled={!ready}
          loading={busy}
          onPress={confirm}
        />
      </View>
    </KeyboardAvoidingView>
  );
}

function Line({ label, value, last }: { label: string; value: string; last?: boolean }) {
  return (
    <View style={[styles.line, !last && styles.lineRule]}>
      <Text style={styles.lineLabel}>{label}</Text>
      <Text style={styles.lineValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  body: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 24 },
  label: { fontFamily: fonts.medium, fontSize: 15, color: colors.mute },
  amountRow: { marginTop: 4, flexDirection: 'row', alignItems: 'center', gap: 2 },
  dollar: { fontFamily: fonts.extrabold, fontSize: 48, letterSpacing: tracking(-5, 48), color: colors.fg },
  placeholder: { color: colors.dim },
  amount: { flex: 1, fontFamily: fonts.extrabold, fontSize: 48, letterSpacing: tracking(-5, 48), color: colors.fg, paddingVertical: 0 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 34, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.08)' },
  chipText: { fontFamily: fonts.semibold, fontSize: 13.5, color: colors.fg },
  hint: { marginTop: 6, fontFamily: fonts.medium, fontSize: 13.5, color: colors.mute },
  bad: { color: colors.down },
  field: { marginTop: 8, height: 54, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 16, paddingRight: 10, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.12)' },
  fieldBad: { borderColor: colors.down },
  input: { flex: 1, fontFamily: fonts.semibold, fontSize: 15.5, color: colors.fg, paddingVertical: 0 },
  lines: { marginTop: 28 },
  line: { height: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  lineRule: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.1)' },
  lineLabel: { fontFamily: fonts.medium, fontSize: 15, color: colors.mute },
  lineValue: { fontFamily: fonts.semibold, fontSize: 15, color: colors.fg },
  warn: { marginTop: 18, fontFamily: fonts.medium, fontSize: 13, lineHeight: 19, color: colors.mute },
  footer: { paddingHorizontal: 20, paddingTop: 8 },
});
