import { router } from 'expo-router';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withTiming } from 'react-native-reanimated';
import { useEffect } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Person } from '@/features/avatars/Person';
import { colors, fonts, tracking } from '@/theme';

import { dollars } from '@/features/home/numbers';
import type { NearbyPerson } from '@/lib/api';
import { useT } from '@/lib/i18n';

import { useNearby } from './useNearby';

const RINGS = [90, 160, 230];
const OUTER = RINGS[RINGS.length - 1]!;

/** A ring that breathes in and out, each a beat behind the one inside it, so the radar looks like it is feeling around. */
function BreathingRing({ r, index }: { r: number; index: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withDelay(index * 380, withRepeat(withTiming(1, { duration: 1700, easing: Easing.inOut(Easing.sin) }), -1, true));
  }, [t, index]);
  const style = useAnimatedStyle(() => ({
    opacity: 0.1 + t.value * 0.3,
    transform: [{ scale: 0.9 + t.value * 0.1 }],
  }));
  return <Animated.View style={[styles.ring, { width: r * 2, height: r * 2, borderRadius: r }, style]} />;
}

/** A soft ripple that leaves the centre and fades out at the edge, like a sonar ping. */
function Ping({ delay }: { delay: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withDelay(delay, withRepeat(withTiming(1, { duration: 3200, easing: Easing.out(Easing.quad) }), -1, false));
  }, [t, delay]);
  const style = useAnimatedStyle(() => ({
    opacity: (1 - t.value) * 0.55,
    transform: [{ scale: 0.15 + t.value * 0.85 }],
  }));
  return <Animated.View pointerEvents="none" style={[styles.ping, style]} />;
}

export function NearbyScreen() {
  const { people, loading, visible, setVisible, permission, askPermission, error } = useNearby();
  const insets = useSafeAreaInsets();
  const t = useT();
  const km = (m: number) => (m < 1000 ? t('nearby.kmUnder') : t('nearby.km', { km: (m / 1000).toFixed(1) }));
  const away = (p: NearbyPerson) =>
    p.squad
      ? t(p.squad.seatsLeft === 1 ? 'nearby.awaySquad.one' : 'nearby.awaySquad.other', {
          distance: km(p.meters),
          stock: p.squad.stock,
          seats: p.squad.seatsLeft,
          price: dollars(p.squad.seatPrice),
        })
      : t('nearby.away', { distance: km(p.meters) });
  return (
    <View style={styles.root}>
      <View pointerEvents="none" style={styles.tint} />
      <ScreenHeader title={t('nearby.title')} />
      <Text style={styles.note}>{t('nearby.note')}</Text>
      <View style={styles.radar}>
        {RINGS.map((r, i) => (
          <BreathingRing key={r} r={r} index={i} />
        ))}
        <Ping delay={0} />
        <Ping delay={1600} />
        <View style={styles.me}>
          <Icon name="user" size={26} color={colors.ink} strokeWidth={2} />
        </View>
        {people.slice(0, 4).map((p, i) => {
          const angle = (i / 4) * Math.PI * 2 + 0.6;
          const dist = 90 + (i % 3) * 60;
          return (
            <View key={p.handle} style={[styles.peer, { transform: [{ translateX: Math.cos(angle) * dist }, { translateY: Math.sin(angle) * dist }] }]}>
              <Person avatar={p.avatar} size={44} />
              <Text style={styles.dist}>{km(p.meters)}</Text>
            </View>
          );
        })}
      </View>
      {permission !== 'granted' ? (
        <View style={styles.empty}>
          <Text style={styles.emptyTitle}>{permission === 'denied' ? t('nearby.locationOff') : t('nearby.seeAround')}</Text>
          <Text style={styles.emptySub}>
            {permission === 'denied' ? t('nearby.locationOffBody') : t('nearby.allowBody')}
          </Text>
          {permission !== 'denied' && (
            <Pressable accessibilityRole="button" onPress={askPermission} style={styles.allow}>
              <Text style={styles.allowText}>{t('nearby.allow')}</Text>
            </Pressable>
          )}
        </View>
      ) : people.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyTitle}>{loading ? t('nearby.looking') : t('nearby.empty')}</Text>
          <Text style={styles.emptySub}>{error ?? t('nearby.emptyBody')}</Text>
        </View>
      ) : (
        <View style={styles.list}>
          {people.slice(0, 4).map((p) => (
            <Pressable
              key={p.handle}
              accessibilityRole="button"
              onPress={() => (p.squad ? router.push({ pathname: '/squad/[id]', params: { id: p.squad.id } }) : router.push({ pathname: '/u/[handle]', params: { handle: p.handle } }))}
              style={styles.row}
            >
              <Person avatar={p.avatar} size={38} />
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>@{p.handle}</Text>
                <Text style={styles.rowSub}>{away(p)}</Text>
              </View>
            </Pressable>
          ))}
        </View>
      )}
      <View style={[styles.visible, { marginBottom: insets.bottom + 16 }]}>
        <View style={styles.visibleIcon}>
          <Icon name={visible ? 'eye' : 'shield'} size={20} color={colors.goldSoft} strokeWidth={1.9} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.visibleTitle}>{visible ? t('nearby.visibleTitle') : t('nearby.hiddenTitle')}</Text>
          <Text style={styles.visibleSub}>{visible ? t('nearby.visibleBody') : t('nearby.hiddenBody')}</Text>
        </View>
        <Switch value={visible} onValueChange={setVisible} trackColor={{ true: colors.goldSoft, false: 'rgba(255,255,255,0.14)' }} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  tint: { display: 'none' },
  note: { textAlign: 'center', fontFamily: fonts.medium, fontSize: 13, color: colors.mute },
  radar: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', borderWidth: 1, borderColor: 'rgba(237,235,230,1)' },
  ping: { position: 'absolute', width: OUTER * 2, height: OUTER * 2, borderRadius: OUTER, borderWidth: 1.5, borderColor: colors.goldSoft, backgroundColor: 'rgba(217,208,174,0.06)' },
  me: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.goldSoft },
  peer: { position: 'absolute', alignItems: 'center', gap: 4 },
  dist: { fontFamily: fonts.semibold, fontSize: 11, color: colors.mute },
  visible: { marginHorizontal: 20, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 24, backgroundColor: colors.card },
  visibleIcon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.07)' },
  visibleTitle: { fontFamily: fonts.bold, fontSize: 15, color: colors.fg },
  visibleSub: { marginTop: 2, fontFamily: fonts.medium, fontSize: 12.5, color: colors.mute },
  list: { marginHorizontal: 20, marginBottom: 12, gap: 8 },
  row: { padding: 12, flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 20, backgroundColor: colors.card },
  rowTitle: { fontFamily: fonts.bold, fontSize: 15, color: colors.fg },
  rowSub: { marginTop: 2, fontFamily: fonts.medium, fontSize: 12.5, color: colors.mute },
  allow: { marginTop: 10, paddingHorizontal: 22, paddingVertical: 12, borderRadius: 999, backgroundColor: colors.goldSoft },
  allowText: { fontFamily: fonts.bold, fontSize: 15, color: colors.ink },
  empty: { paddingHorizontal: 40, paddingBottom: 16, alignItems: 'center', gap: 6 },
  emptyTitle: { fontFamily: fonts.extrabold, fontSize: 22, letterSpacing: tracking(-3, 22), color: colors.fg },
  emptySub: { textAlign: 'center', fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, color: colors.mute },
});
