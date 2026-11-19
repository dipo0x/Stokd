import { BlurView } from 'expo-blur';
import * as Haptics from 'expo-haptics';
import { useEffect, useMemo, type ReactNode } from 'react';
import { PanResponder, StyleSheet, Text, View } from 'react-native';
import Animated, {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { Icon } from '@/components/Icon';
import { LogoMark } from '@/components/LogoMark';
import { useT } from '@/lib/i18n';
import { ease, useKeyframes } from '@/motion';
import { colors, fonts, tracking } from '@/theme';

import { useTilt } from './useTilt';

const guilloche = [210, 228, 246, 264, 282];

// Resting slots. The back card sits 29pt higher at 290/320 scale, as drawn.
const BACK_Y = -29;
const BACK_SCALE = 290 / 320;

// How far a drag has to travel to fully flip, and how far to commit on release.
const DRAG_DISTANCE = 220;
const COMMIT_AT = 0.35;
const FLIP_MS = 620;

type Flip = {
  /** Which card is in front: 0 = member card, 1 = passkey card. */
  front: SharedValue<number>;
  /** 0..1 progress of the front card flipping away to the back. */
  progress: SharedValue<number>;
  /** +1 flips to the right, -1 to the left. */
  dir: SharedValue<number>;
};

/**
 * One card in the stack. `d` is its distance from the front slot (0 front, 1 back).
 * The card leaving the front turns edge-on (90°), swaps behind at the midpoint and
 * settles into the back slot; the card behind rises into the front at the same time.
 */
function StackCard({
  index,
  flip,
  float,
  entryStyle,
  children,
}: {
  index: 0 | 1;
  flip: Flip;
  float: SharedValue<number>;
  entryStyle: object;
  children: ReactNode;
}) {
  const slotStyle = useAnimatedStyle(() => {
    const leaving = flip.front.value === index;
    const p = flip.progress.value;
    const d = leaving ? p : 1 - p;
    return { zIndex: d < 0.5 ? 2 : 1 };
  });

  const flipStyle = useAnimatedStyle(() => {
    const leaving = flip.front.value === index;
    const p = flip.progress.value;
    const d = leaving ? p : 1 - p;
    const turn = leaving ? (p < 0.5 ? p * 180 : (p - 1) * 180) * flip.dir.value : 0;
    return {
      transform: [
        { perspective: 900 },
        { translateY: interpolate(d, [0, 1], [0, BACK_Y]) + float.value * (1 - d) },
        { scale: interpolate(d, [0, 1], [1, BACK_SCALE]) },
        { rotateY: `${turn}deg` },
      ],
    };
  });

  const dimStyle = useAnimatedStyle(() => {
    const p = flip.progress.value;
    const d = flip.front.value === index ? p : 1 - p;
    return { opacity: interpolate(d, [0, 1], [0, 0.45]) };
  });

  return (
    <Animated.View style={[styles.slot, entryStyle, slotStyle]}>
      <Animated.View style={[styles.fill, flipStyle]}>
        {children}
        <Animated.View pointerEvents="none" style={[styles.dim, dimStyle]} />
      </Animated.View>
    </Animated.View>
  );
}

/** The passkey "member card" that drops in, glints and floats. Tap or swipe to flip. */
export function MemberCard({ active, handle }: { active: boolean; handle: string }) {
  const t = useT();
  // Intro: the back card rises in, the member card drops in with a tilt.
  const backOpacity = useKeyframes([[0.1, 0], [0.5, 1]], active);
  const backY = useKeyframes([[0.1, 120], [0.9, 0, ease.outBack]], active);
  const opacity = useKeyframes([[0, 0], [0.4, 1]], active);
  const y = useKeyframes([[0, 140], [0.8, 0, ease.outBack]], active);
  const tilt = useKeyframes([[0, 8], [0.8, 0]], active);
  // Whichever card is in front floats.
  const float = useKeyframes([[0, 0], [0.8, 0]], active, [[0, 0], [1.4, -6, ease.inOut], [2.6, 0, ease.inOut]]);
  const shimmerX = useKeyframes([[1, 0], [2, 520, ease.inOut]], active);
  const chipScale = useKeyframes([[1.6, 1], [1.9, 1.12], [2.2, 1, ease.inOut]], active);

  const flip: Flip = {
    front: useSharedValue(0),
    progress: useSharedValue(0),
    dir: useSharedValue(1),
  };

  // Leaving the screen puts the member card back in front.
  useEffect(() => {
    if (active) return;
    flip.front.set(0);
    flip.progress.set(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  const settle = (commit: boolean) => {
    const { front, progress } = flip;
    const remaining = commit ? 1 - progress.get() : progress.get();
    progress.set(
      withTiming(
        commit ? 1 : 0,
        { duration: Math.max(180, FLIP_MS * remaining), easing: ease.inOut },
        (finished) => {
          'worklet';
          if (finished && commit) {
            front.set(1 - front.get());
            progress.set(0);
          }
        },
      ),
    );
    if (commit) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  };

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 6,
        // Keep the gesture once it starts, so a sideways drag is never stolen.
        onPanResponderTerminationRequest: () => false,
        onPanResponderMove: (_e, g) => {
          if (Math.abs(g.dx) < 6) return;
          flip.dir.set(g.dx >= 0 ? 1 : -1);
          flip.progress.set(Math.min(1, Math.abs(g.dx) / DRAG_DISTANCE));
        },
        onPanResponderRelease: (_e, g) => {
          const tap = Math.abs(g.dx) < 6 && Math.abs(g.dy) < 6;
          if (tap) {
            flip.dir.set(1);
            settle(true);
            return;
          }
          const fling = Math.abs(g.vx) > 0.5 && Math.sign(g.vx) === flip.dir.get();
          settle(fling || flip.progress.get() > COMMIT_AT);
        },
        onPanResponderTerminate: () => settle(false),
      }),
    // Shared values are stable refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const backEntry = useAnimatedStyle(() => ({
    opacity: backOpacity.value,
    transform: [{ translateY: backY.value }],
  }));
  const frontEntry = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: y.value }, { rotate: `${tilt.value}deg` }],
  }));
  const shimmerStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: shimmerX.value }, { rotate: '24deg' }],
  }));
  const chipStyle = useAnimatedStyle(() => ({ transform: [{ scale: chipScale.value }] }));

  // The whole stack leans with the phone: roll it left and the cards slide and turn left.
  const lean = useTilt(active);
  const leanStyle = useAnimatedStyle(() => ({
    transform: [
      { perspective: 900 },
      { translateX: lean.x.value * 18 },
      { translateY: lean.y.value * 8 },
      { rotateY: `${lean.x.value * 10}deg` },
      { rotateX: `${lean.y.value * -8}deg` },
    ],
  }));

  return (
    <View
      style={styles.stage}
      accessible
      accessibilityRole="button"
      accessibilityLabel={t('onboarding.memberCard.label')}
      accessibilityHint={t('onboarding.memberCard.hint')}
      onAccessibilityTap={() => settle(true)}
      {...pan.panHandlers}
    >
      <Animated.View pointerEvents="box-none" style={[styles.tiltLayer, leanStyle]}>
        <StackCard index={1} flip={flip} float={float} entryStyle={backEntry}>
          <View style={[styles.card, styles.backCard]}>
            <View style={styles.clip}>
              <View style={styles.stripe} />
              <View style={styles.signature}>
                <Text style={styles.signatureText} numberOfLines={1}>
                  @{handle}
                </Text>
              </View>
              <View style={styles.keyChip}>
                <Icon name="faceId" size={22} color="#E9E1C6" strokeWidth={1.8} />
              </View>
              <Text style={styles.fine}>
                {t('onboarding.memberCard.fine')}
              </Text>
              <Text style={styles.backLabel}>BASE ACCOUNT</Text>
            </View>
          </View>
        </StackCard>

        <StackCard index={0} flip={flip} float={float} entryStyle={frontEntry}>
          <View style={[styles.card, styles.frontCard]}>
            <View style={styles.clip}>
              <View style={styles.brand}>
                <LogoMark size={35.2} />
                <Text style={styles.wordmark}>stokd</Text>
              </View>
              <Animated.View style={[styles.chip, chipStyle]}>
                <BlurView intensity={20} tint="dark" style={StyleSheet.absoluteFill} />
                <Icon name="faceId" size={28} color="#E9E1C6" strokeWidth={1.8} />
              </Animated.View>
              <Text style={styles.handle}>@{handle}</Text>
              <Text style={styles.since}>{t('onboarding.memberCard.since')}</Text>
              <Animated.View pointerEvents="none" style={[styles.shimmer, shimmerStyle]} />
              {guilloche.map((r) => (
                <View
                  key={r}
                  pointerEvents="none"
                  style={[styles.ring, { left: 330 - r, top: 150 - r, width: r * 2, height: r * 2, borderRadius: r }]}
                />
              ))}
            </View>
          </View>
        </StackCard>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { height: 260, alignItems: 'center' },
  tiltLayer: { ...StyleSheet.absoluteFill, alignItems: 'center' },
  slot: { position: 'absolute', top: 45, width: 320, height: 204 },
  fill: { flex: 1 },
  card: { flex: 1, borderRadius: 28 },
  frontCard: {
    backgroundImage: 'linear-gradient(225deg, #3B352E 0%, #221F1B 60%, #151311 100%)',
    boxShadow: '0 24px 50px rgba(0,0,0,0.6), inset 0 1px 0 rgba(255,255,255,0.12)',
  },
  backCard: {
    backgroundImage: 'linear-gradient(225deg, #2A2622 0%, #1B1916 55%, #141210 100%)',
    boxShadow: '0 16px 40px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.08)',
  },
  dim: { position: 'absolute', inset: 0, borderRadius: 28, backgroundColor: '#0C0B0A' },
  clip: { flex: 1, borderRadius: 28, overflow: 'hidden' },

  // Front
  brand: { position: 'absolute', left: 22, top: 22, flexDirection: 'row', alignItems: 'center', gap: 7 },
  wordmark: {
    fontFamily: fonts.extrabold,
    fontSize: 18,
    letterSpacing: tracking(-4, 18),
    color: colors.fg,
  },
  chip: {
    position: 'absolute',
    left: 246,
    top: 22,
    width: 52,
    height: 52,
    borderRadius: 16,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  handle: {
    position: 'absolute',
    left: 22,
    top: 120,
    fontFamily: fonts.extrabold,
    fontSize: 26,
    letterSpacing: tracking(-3, 26),
    color: colors.fg,
  },
  since: {
    position: 'absolute',
    left: 22,
    top: 160,
    fontFamily: fonts.bold,
    fontSize: 10.5,
    letterSpacing: tracking(8, 10.5),
    color: colors.mute,
  },
  shimmer: {
    position: 'absolute',
    left: -188,
    top: -60,
    width: 70,
    height: 320,
    backgroundImage:
      'linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(246,237,207,0.22) 50%, rgba(255,255,255,0) 100%)',
  },
  ring: {
    position: 'absolute',
    borderWidth: 1,
    borderColor: 'rgba(217,208,174,0.05)',
  },

  // Back
  stripe: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 26,
    height: 40,
    backgroundImage: 'linear-gradient(180deg, #0B0A09, #050504)',
  },
  signature: {
    position: 'absolute',
    left: 22,
    top: 84,
    width: 196,
    height: 38,
    borderRadius: 9,
    justifyContent: 'center',
    paddingHorizontal: 12,
    backgroundImage: 'linear-gradient(100deg, #EDE6CF 0%, #D9CFAE 100%)',
  },
  signatureText: {
    fontFamily: fonts.extrabold,
    fontSize: 17,
    letterSpacing: tracking(-3, 17),
    color: colors.ink,
    transform: [{ rotate: '-3deg' }],
  },
  keyChip: {
    position: 'absolute',
    left: 254,
    top: 81,
    width: 44,
    height: 44,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  fine: {
    position: 'absolute',
    left: 22,
    right: 22,
    top: 136,
    fontFamily: fonts.medium,
    fontSize: 11,
    lineHeight: 15,
    letterSpacing: tracking(-0.2, 11),
    color: colors.mute,
  },
  backLabel: {
    position: 'absolute',
    right: 22,
    bottom: 16,
    fontFamily: fonts.bold,
    fontSize: 9.5,
    letterSpacing: tracking(8, 9.5),
    color: colors.dim,
  },
});
