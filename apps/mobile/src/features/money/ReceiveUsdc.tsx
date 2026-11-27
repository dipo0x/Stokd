import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, Share, StyleSheet, Text, View } from 'react-native';
import Animated, { type SharedValue, useAnimatedStyle } from 'react-native-reanimated';
import QR from 'qrcode';
import Svg, { Circle, Rect } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DragSheet } from '@/components/DragSheet';
import { GlassIconButton } from '@/components/GlassIconButton';
import { Icon } from '@/components/Icon';
import { Person } from '@/features/avatars/Person';
import { useActivity } from '@/features/activity/useActivity';
import { dollars } from '@/features/home/numbers';
import { useQuery } from '@/lib/cache';
import { intlTag, useT } from '@/lib/i18n';
import { queries } from '@/lib/queries';
import { colors, fonts, tracking } from '@/theme';


const INK = '#0E0D0C';

/**
 * A QR code drawn as round dots with rounded finder squares, and room cut out in the middle for
 * the avatar. Dark on white so every scanner reads it; error correction is the highest level so
 * the hole in the middle costs nothing.
 */
function DotQR({ value, size, hole }: { value: string; size: number; hole: number }) {
  const { n, dark } = useMemo(() => {
    const q = QR.create(value, { errorCorrectionLevel: 'H' });
    return { n: q.modules.size, dark: Array.from(q.modules.data as ArrayLike<number>) };
  }, [value]);

  const cell = size / n;
  const mid = n / 2;
  const holeCells = hole / cell / 2 + 0.5;
  const inFinder = (r: number, c: number) => (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);

  const dots: React.ReactNode[] = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!dark[r * n + c] || inFinder(r, c)) continue;
      if (Math.hypot(r + 0.5 - mid, c + 0.5 - mid) < holeCells) continue;
      dots.push(<Circle key={`${r}-${c}`} cx={(c + 0.5) * cell} cy={(r + 0.5) * cell} r={cell * 0.46} fill={INK} />);
    }
  }

  const finder = (r: number, c: number) => (
    <>
      <Rect x={c * cell + cell * 0.5} y={r * cell + cell * 0.5} width={cell * 6} height={cell * 6} rx={cell * 2} fill="none" stroke={INK} strokeWidth={cell} />
      <Rect x={(c + 2) * cell} y={(r + 2) * cell} width={cell * 3} height={cell * 3} rx={cell * 1.1} fill={INK} />
    </>
  );

  return (
    <Svg width={size} height={size}>
      {dots}
      {finder(0, 0)}
      {finder(0, n - 7)}
      {finder(n - 7, 0)}
    </Svg>
  );
}

/** Empty space that opens up as the sheet is pulled to full screen, so the content spreads out to fill it. */
function Spread({ expand, by }: { expand: SharedValue<number>; by: number }) {
  const style = useAnimatedStyle(() => ({ height: expand.value * by }));
  return <Animated.View style={style} />;
}

/** The QR grows a little at full screen. */
/** Grows the QR as the sheet is pulled up. A component, since the sheet's content is a render callback. */
function QrScale({ expand, children }: { expand: SharedValue<number>; children: ReactNode }) {
  const style = useAnimatedStyle(() => ({ transform: [{ scale: 1 + expand.value * 0.22 }], marginVertical: expand.value * 22 }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

const QR_SIZE = 188;
const HOLE = 46;

/** Deposit sheet: your wallet address as a QR with your avatar in the middle, live watch for the money, one-tap copy. */
export function ReceiveUsdc() {
  const t = useT();
  const insets = useSafeAreaInsets();
  const me = useQuery(queries.me()).data;
  const address = me?.address ?? null;
  const balance = useQuery(queries.balance());
  const [copied, setCopied] = useState(false);
  // Money that has already arrived, from the wallet's real history (newest first).
  const activity = useActivity();
  const deposits = (activity.items ?? []).filter((i) => i.kind === 'deposit').slice(0, 2);
  const [received, setReceived] = useState<string | null>(null);
  const start = useRef<bigint | null>(null);

  // Watch the balance while this sheet is open, so a deposit shows up the moment it lands.
  useEffect(() => {
    const id = setInterval(() => balance.refresh(), 6000);
    return () => clearInterval(id);
  }, [balance]);
  useEffect(() => {
    if (balance.data == null) return;
    const now = BigInt(balance.data);
    if (start.current == null) start.current = now;
    else if (now > start.current) {
      setReceived(dollars(now - start.current));
      void activity.refresh();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      start.current = now;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [balance.data]);

  const copy = async () => {
    if (!address) return;
    await Clipboard.setStringAsync(address);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const cut = address ? Math.ceil(address.length / 2) : 0;
  const network = 'Base';
  // The bold asset sits inside the sentence, so translators can move it.
  const [noteBefore, noteAfter = ''] = t('money.receive.note').split('{asset}');

  return (
    <DragSheet
      footer={() => (
        <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
        <Pressable accessibilityRole="button" onPress={copy} style={({ pressed }) => [styles.copy, pressed && { opacity: 0.88 }]}>
            <Icon name={copied ? 'check' : 'copy'} size={19} color={INK} />
            <Text style={styles.copyText}>{copied ? t('money.receive.copied') : t('money.receive.copy')}</Text>
          </Pressable>
        </View>
      )}
    >
      {({ close, expand, extra }) => (
      <View style={styles.sheet}>
        <View style={styles.head}>
          <GlassIconButton icon="chevronLeft" size={42} accessibilityLabel={t('common.back')} onPress={close} />
          <View style={{ alignItems: 'center' }}>
            <Text style={styles.title}>{t('money.receive.title')}</Text>
            <Text style={styles.netText}>{network}</Text>
          </View>
          <GlassIconButton icon="share" size={42} accessibilityLabel={t('money.receive.share')} onPress={() => address && Share.share({ message: address })} />
        </View>

        <Spread expand={expand} by={extra * 0.16} />
        <QrScale expand={expand}>
        <View style={styles.qrCard}>
          {address ? (
            <View style={{ width: QR_SIZE, height: QR_SIZE }}>
              <DotQR value={address} size={QR_SIZE} hole={HOLE} />
              <View style={[styles.avatar, { width: HOLE, height: HOLE, borderRadius: HOLE / 2, left: (QR_SIZE - HOLE) / 2, top: (QR_SIZE - HOLE) / 2 }]}>
                <Person avatar={me?.avatar} size={HOLE - 6} />
              </View>
            </View>
          ) : (
            <View style={{ width: QR_SIZE, height: QR_SIZE }} />
          )}
        </View>
        </QrScale>
        <Spread expand={expand} by={extra * 0.1} />
        {me?.handle && <Text style={styles.handle}>@{me.handle}</Text>}
        <Spread expand={expand} by={extra * 0.1} />

        <Pressable onPress={copy} style={styles.addressCard}>
          <View style={{ flex: 1 }}>
            <Text style={styles.addressLabel}>{t('money.receive.wallet')}</Text>
            <Text selectable style={styles.address}>
              {address ? `${address.slice(0, cut)}\n${address.slice(cut)}` : t('common.loading')}
            </Text>
          </View>
          <Icon name={copied ? 'check' : 'copy'} size={20} color={copied ? colors.up : colors.mute} />
        </Pressable>

        <Spread expand={expand} by={extra * 0.1} />
        <View style={styles.facts}>
          <View style={styles.fact}>
            <Icon name="shield" size={18} color={colors.mute} strokeWidth={1.6} />
            <Text style={styles.factText}>
              {noteBefore}
              <Text style={styles.strong}>{t('money.receive.asset', { network })}</Text>
              {noteAfter}
            </Text>
          </View>
          <View style={styles.fact}>
            <Icon name="clock" size={18} color={colors.mute} strokeWidth={1.6} />
            <Text style={styles.factText}>{t('money.receive.timing')}</Text>
          </View>
        </View>

        <View style={styles.rule} />
        <View style={styles.depositsHead}>
          <Text style={styles.depositsTitle}>{t('money.receive.deposits')}</Text>
          {received ? <Text style={[styles.depositsNote, { color: colors.up }]}>{t('money.receive.received', { amount: received })}</Text> : null}
        </View>
        {deposits.length === 0 ? (
          <Text style={styles.empty}>{t('money.receive.empty')}</Text>
        ) : (
          <View style={styles.deposits}>
            {deposits.map((d) => (
              <View key={d.id} style={styles.depositRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.depositTitle}>{d.title}</Text>
                  <Text style={styles.depositSub}>{new Date(d.at).toLocaleDateString(intlTag(), { month: 'short', day: 'numeric' })}</Text>
                </View>
                <Text style={[styles.depositAmount, d.status === 'reversed' && { color: colors.mute }]}>{d.amount}</Text>
              </View>
            ))}
          </View>
        )}
        <Text style={styles.link} onPress={() => router.push('/activity')} accessibilityRole="button">
          {t('money.receive.all')}
        </Text>

      </View>
      )}
    </DragSheet>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: {
    paddingHorizontal: 20,
    alignItems: 'center',
  },
  head: { marginTop: 4, width: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  circle: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  title: { fontFamily: fonts.bold, fontSize: 17, color: colors.fg },
  netText: { marginTop: 2, fontFamily: fonts.medium, fontSize: 13, color: colors.mute },
  qrCard: {
    marginTop: 18,
    padding: 16,
    borderRadius: 28,
    backgroundColor: '#FFFFFF',
  },
  avatar: { position: 'absolute', alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  handle: { marginTop: 14, fontFamily: fonts.extrabold, fontSize: 20, letterSpacing: tracking(-1.5, 20), color: '#FFFFFF' },
  addressCard: { marginTop: 14, width: '100%', padding: 14, flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.1)' },
  addressLabel: { fontFamily: fonts.bold, fontSize: 10.5, letterSpacing: 1.6, color: colors.dim },
  address: { marginTop: 5, fontFamily: fonts.semibold, fontSize: 14.5, lineHeight: 14.5 * 1.4, color: colors.fg },
  strong: { fontFamily: fonts.semibold, color: colors.fg },
  facts: { width: '100%', gap: 12, paddingHorizontal: 4 },
  fact: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  factText: { flex: 1, fontFamily: fonts.medium, fontSize: 14.5, lineHeight: 20, color: colors.body },
  rule: { marginTop: 20, width: '100%', height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.1)' },
  depositsHead: { marginTop: 18, width: '100%', flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 4 },
  depositsTitle: { fontFamily: fonts.semibold, fontSize: 17, letterSpacing: tracking(-1, 17), color: colors.fg },
  depositsNote: { fontFamily: fonts.medium, fontSize: 13.5 },
  empty: { marginTop: 8, width: '100%', paddingHorizontal: 4, fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, color: colors.mute },
  deposits: { marginTop: 4, width: '100%' },
  depositRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 4, gap: 12 },
  depositTitle: { fontFamily: fonts.semibold, fontSize: 15, color: colors.fg },
  depositSub: { marginTop: 1, fontFamily: fonts.medium, fontSize: 13, color: colors.mute },
  depositAmount: { fontFamily: fonts.semibold, fontSize: 15, color: colors.up, fontVariant: ['tabular-nums'] },
  link: { marginTop: 6, padding: 8, fontFamily: fonts.medium, fontSize: 13.5, color: colors.mute },
  footer: { paddingHorizontal: 20 },
  copy: { marginTop: 16, width: '100%', height: 54, borderRadius: 27, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: '#FFFFFF' },
  copyText: { fontFamily: fonts.bold, fontSize: 16.5, color: INK },
});
