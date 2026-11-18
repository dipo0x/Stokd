import { BlurView } from 'expo-blur';
import * as Haptics from 'expo-haptics';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import Animated, { Easing, interpolate, runOnJS, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassIconButton } from '@/components/GlassIconButton';
import { Icon, type IconName } from '@/components/Icon';
import { fetchOnrampReady, fetchOnrampUrl } from '@/lib/api';
import { t as tr, useT, type Key } from '@/lib/i18n';
import { colors, fonts, tracking } from '@/theme';

type Option = {
  icon: IconName;
  title: Key;
  note: Key;
  route: '/add-money/receive' | '/add-money/bank' | '/add-money/card';
  /** Opens a real checkout when switched on. */
  checkout?: 'bank' | 'card';
  tint: string;
  soon?: boolean;
};

const options: Option[] = [
  { icon: 'qr', title: 'money.add.crypto', note: 'money.add.crypto.note', route: '/add-money/receive', tint: '#2FD574' },
  { icon: 'bank', title: 'money.bank.title', note: 'money.add.bank.note', route: '/add-money/bank', tint: '#7CC4FF', checkout: 'bank' },
  { icon: 'card', title: 'money.card.title', note: 'money.add.card.note', route: '/add-money/card', tint: '#FFB04D', checkout: 'card' },
];

const liquid = isLiquidGlassAvailable();

/** Translucent sheet body: Liquid Glass on iOS 26, a dark frosted blur elsewhere. */
function SheetBody({ children, bottom }: { children: ReactNode; bottom: number }) {
  const style = [styles.sheet, { paddingBottom: bottom }];
  if (liquid) {
    return (
      <GlassView glassEffectStyle="regular" colorScheme="dark" style={style}>
        {children}
      </GlassView>
    );
  }
  return (
    <View style={[style, styles.sheetFallback]}>
      <BlurView intensity={50} tint="dark" style={StyleSheet.absoluteFill} />
      {children}
    </View>
  );
}

/** Where cash comes from: a small glass sheet with three choices. */
export function AddMoney() {
  const t = useT();
  const insets = useSafeAreaInsets();
  const { height: screenH } = useWindowDimensions();
  // 0 = off the bottom of the screen, 1 = in place.
  const shown = useSharedValue(0);
  useEffect(() => {
    shown.set(withSpring(1, { damping: 22, stiffness: 190, mass: 0.9 }));
  }, [shown]);
  const leave = useCallback(() => router.back(), []);
  const close = useCallback(() => {
    shown.set(
      withTiming(0, { duration: 240, easing: Easing.in(Easing.cubic) }, (done) => {
        if (done) runOnJS(leave)();
      }),
    );
  }, [leave, shown]);
  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: interpolate(shown.value, [0, 1], [screenH * 0.6, 0]) }], opacity: Math.min(1, shown.value * 2.5) }));
  const scrimStyle = useAnimatedStyle(() => ({ opacity: shown.value }));

  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    fetchOnrampReady().then(setReady).catch(() => setReady(false));
  }, []);

  const open = async (o: Option) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    // Not switched on yet: the "tell me when" page.
    if (o.checkout && !ready) return router.push(o.route);
    if (!o.checkout) return router.push(o.route);
    setBusy(o.route);
    try {
      const url = await fetchOnrampUrl(o.checkout);
      await WebBrowser.openBrowserAsync(url, { presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET });
      close();
    } catch {
      Alert.alert(tr('money.add.checkoutFail'), tr('common.tryAgain'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.root}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.scrim, scrimStyle]}>
        <Pressable accessibilityLabel={t('common.close')} style={StyleSheet.absoluteFill} onPress={close} />
      </Animated.View>
      <Animated.View style={sheetStyle}>
      <SheetBody bottom={insets.bottom + 18}>
        <View style={styles.grab} />
        <View style={styles.head}>
          <View>
            <Text style={styles.title}>{t('money.add.title')}</Text>
            <Text style={styles.sub}>{t('money.add.sub')}</Text>
          </View>
          <GlassIconButton icon="close" size={44} accessibilityLabel={t('common.close')} onPress={close} />
        </View>

        <View style={styles.list}>
          {options.map((o) => (
            <Pressable
              key={o.route}
              accessibilityRole="button"
              disabled={busy != null}
              onPress={() => open(o)}
              style={({ pressed }) => [styles.row, o.checkout && !ready && { opacity: 0.62 }, pressed && { backgroundColor: 'rgba(255,255,255,0.12)' }]}
            >
              <View style={[styles.tile, { backgroundColor: `${o.tint}26` }]}>
                <Icon name={o.icon} size={25} color={o.tint} strokeWidth={1.9} />
              </View>
              <View style={styles.text}>
                <Text style={styles.rowTitle}>{t(o.title)}</Text>
                <Text style={styles.note} numberOfLines={1}>
                  {t(o.note)}
                </Text>
              </View>
              {busy === o.route ? <ActivityIndicator color={colors.mute} /> : o.checkout && !ready ? <Text style={styles.soon}>{t('common.soon')}</Text> : <Icon name="chevronRight" size={18} color={colors.mute} />}
            </Pressable>
          ))}
        </View>
      </SheetBody>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end', paddingHorizontal: 10 },
  scrim: { backgroundColor: 'rgba(0,0,0,0.38)' },
  sheet: { overflow: 'hidden', paddingHorizontal: 16, paddingTop: 10, borderRadius: 38 },
  sheetFallback: { backgroundColor: 'rgba(24,24,26,0.6)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.16)' },
  grab: { alignSelf: 'center', width: 38, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.3)' },
  head: { marginTop: 16, paddingLeft: 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontFamily: fonts.extrabold, fontSize: 27, letterSpacing: tracking(-2.5, 27), color: '#FFFFFF' },
  sub: { marginTop: 2, fontFamily: fonts.medium, fontSize: 15, color: colors.subtle },
  list: { marginTop: 22, gap: 10 },
  row: { paddingVertical: 16, paddingHorizontal: 15, flexDirection: 'row', alignItems: 'center', gap: 15, borderRadius: 26, backgroundColor: 'rgba(255,255,255,0.07)' },
  tile: { width: 50, height: 50, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, gap: 1 },
  rowTitle: { fontFamily: fonts.bold, fontSize: 18.5, color: '#FFFFFF' },
  note: { fontFamily: fonts.medium, fontSize: 14.5, color: colors.subtle },
  soon: { overflow: 'hidden', paddingHorizontal: 11, paddingVertical: 4, borderRadius: 999, fontFamily: fonts.bold, fontSize: 12.5, color: colors.fg, backgroundColor: 'rgba(255,255,255,0.14)' },
});
