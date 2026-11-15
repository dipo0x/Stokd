import { BlurView } from 'expo-blur';
import * as Haptics from 'expo-haptics';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassIconButton } from '@/components/GlassIconButton';
import { Icon, type IconName } from '@/components/Icon';
import { colors, fonts, tracking } from '@/theme';

type Option = {
  icon: IconName;
  title: string;
  note: string;
  route: '/add-money/receive' | '/add-money/bank' | '/add-money/card';
  tint: string;
  soon?: boolean;
};

const options: Option[] = [
  { icon: 'qr', title: 'Crypto', note: 'USDC on Base, from any wallet', route: '/add-money/receive', tint: '#2FD574' },
  { icon: 'bank', title: 'Bank transfer', note: 'Naira to USDC in minutes', route: '/add-money/bank', tint: '#7CC4FF', soon: true },
  { icon: 'card', title: 'Debit card', note: 'Top up in your own currency', route: '/add-money/card', tint: '#FFB04D', soon: true },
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
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.root}>
      <Pressable accessibilityLabel="Close" style={StyleSheet.absoluteFill} onPress={() => router.back()} />
      <SheetBody bottom={insets.bottom + 18}>
        <View style={styles.grab} />
        <View style={styles.head}>
          <View>
            <Text style={styles.title}>Add money</Text>
            <Text style={styles.sub}>Cash here is USDC on Base</Text>
          </View>
          <GlassIconButton icon="close" size={44} accessibilityLabel="Close" onPress={() => router.back()} />
        </View>

        <View style={styles.list}>
          {options.map((o) => (
            <Pressable
              key={o.title}
              accessibilityRole="button"
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                router.push(o.route);
              }}
              style={({ pressed }) => [styles.row, o.soon && { opacity: 0.62 }, pressed && { backgroundColor: 'rgba(255,255,255,0.12)' }]}
            >
              <View style={[styles.tile, { backgroundColor: `${o.tint}26` }]}>
                <Icon name={o.icon} size={25} color={o.tint} strokeWidth={1.9} />
              </View>
              <View style={styles.text}>
                <Text style={styles.rowTitle}>{o.title}</Text>
                <Text style={styles.note} numberOfLines={1}>
                  {o.note}
                </Text>
              </View>
              {o.soon ? <Text style={styles.soon}>Soon</Text> : <Icon name="chevronRight" size={18} color={colors.mute} />}
            </Pressable>
          ))}
        </View>
      </SheetBody>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end', paddingHorizontal: 10, backgroundColor: 'rgba(0,0,0,0.28)' },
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
