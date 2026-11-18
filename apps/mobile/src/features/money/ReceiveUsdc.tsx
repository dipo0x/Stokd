import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, Share, StyleSheet, Text, View } from 'react-native';
import Animated, { type SharedValue, Easing, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import QR from 'qrcode';
import Svg, { Circle, Rect } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DragSheet } from '@/components/DragSheet';
import { GlassIconButton } from '@/components/GlassIconButton';
import { Icon } from '@/components/Icon';
import { Person } from '@/features/avatars/Person';
import { dollars } from '@/features/home/numbers';
import { useQuery } from '@/lib/cache';
import { useT } from '@/lib/i18n';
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

/** Soft pulse for the "waiting" dot. */
function Pulse({ color }: { color: string }) {
  const o = useSharedValue(1);
  useEffect(() => {
    o.value = withRepeat(withSequence(withTiming(0.25, { duration: 900, easing: Easing.inOut(Easing.ease) }), withTiming(1, { duration: 900 })), -1);
  }, [o]);
  const style = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View style={[{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }, style]} />;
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
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      start.current = now;
    }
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
        <View pointerEvents="none" style={styles.glow} />

        <View style={styles.head}>
          <GlassIconButton icon="chevronLeft" size={42} accessibilityLabel={t('common.back')} onPress={close} />
          <View style={{ alignItems: 'center' }}>
            <Text style={styles.title}>{t('money.receive.title')}</Text>
            <View style={styles.netPill}>
              <View style={styles.netDot} />
              <Text style={styles.netText}>{network}</Text>
            </View>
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

        <Spread expand={expand} by={extra * 0.12} />
        {received ? (
          <View style={[styles.status, styles.statusOk]}>
            <Icon name="check" size={16} color={colors.up} />
            <Text style={[styles.statusText, { color: colors.up }]}>{t('money.receive.received', { amount: received })}</Text>
          </View>
        ) : (
          <View style={styles.status}>
            <Pulse color={colors.up} />
            <Text style={styles.statusText}>{t('money.receive.waiting')}</Text>
          </View>
        )}

        <Spread expand={expand} by={extra * 0.12} />
        <Text style={styles.note}>
          {noteBefore}
          <Text style={styles.strong}>{t('money.receive.asset', { network })}</Text>
          {noteAfter}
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
  glow: { position: 'absolute', top: -160, left: -20, right: -20, height: 460, backgroundImage: 'linear-gradient(180deg, rgba(47,213,116,0.16), rgba(47,213,116,0))' },
  head: { marginTop: 4, width: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  circle: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  title: { fontFamily: fonts.bold, fontSize: 17, color: colors.fg },
  netPill: { marginTop: 4, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.08)' },
  netDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#4D8DFF' },
  netText: { fontFamily: fonts.semibold, fontSize: 12, color: colors.subtle },
  qrCard: {
    marginTop: 18,
    padding: 16,
    borderRadius: 28,
    backgroundColor: '#FFFFFF',
    boxShadow: '0 12px 40px rgba(47,213,116,0.28)',
  },
  avatar: { position: 'absolute', alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  handle: { marginTop: 14, fontFamily: fonts.extrabold, fontSize: 20, letterSpacing: tracking(-1.5, 20), color: '#FFFFFF' },
  addressCard: { marginTop: 14, width: '100%', padding: 14, flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.1)' },
  addressLabel: { fontFamily: fonts.bold, fontSize: 10.5, letterSpacing: 1.6, color: colors.dim },
  address: { marginTop: 5, fontFamily: fonts.semibold, fontSize: 14.5, lineHeight: 14.5 * 1.4, color: colors.fg },
  status: { marginTop: 14, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, height: 34, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.06)' },
  statusOk: { backgroundColor: 'rgba(47,213,116,0.14)' },
  statusText: { fontFamily: fonts.semibold, fontSize: 13.5, color: colors.subtle },
  note: { marginTop: 12, textAlign: 'center', fontFamily: fonts.medium, fontSize: 13.5, color: colors.mute },
  strong: { fontFamily: fonts.bold, color: '#FFFFFF' },
  footer: { paddingHorizontal: 20 },
  copy: { marginTop: 16, width: '100%', height: 54, borderRadius: 27, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: '#FFFFFF' },
  copyText: { fontFamily: fonts.bold, fontSize: 16.5, color: INK },
});
