import * as Haptics from 'expo-haptics';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, PanResponder, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassIconButton } from '@/components/GlassIconButton';
import { PrimaryButton } from '@/components/PrimaryButton';
import { useT } from '@/lib/i18n';
import { ease } from '@/motion';
import { colors, fonts, tracking } from '@/theme';

import { avatars, type AvatarId } from './art';
import { Avatar, AvatarArt, avatarBg, avatarIds, avatarName } from './Avatar';

const COLS = 4;
const GAP = 12;
const SWIPE = 40;

type Props = {
  visible: boolean;
  selected: AvatarId;
  onSelect: (id: AvatarId) => void;
  onClose: () => void;
};

/** A random whole number from 0 up to, not including, `n`. */
const randomIndex = (n: number) => Math.floor(Math.random() * n);

/**
 * "Mint your face": the pick sits on a tilted token card over a glow in its own colour,
 * with its traits underneath and the whole collection in a grid. Swipe the card, tap a
 * tile, or roll the dice. Nothing is saved until "Set as avatar".
 */
export function AvatarPicker({ visible, selected, onSelect, onClose }: Props) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [draft, setDraft] = useState<AvatarId>(selected);
  const [rolling, setRolling] = useState(false);
  // Reopening starts again from the saved avatar (set while rendering, not in an effect).
  const [openFor, setOpenFor] = useState(visible);
  if (visible !== openFor) {
    setOpenFor(visible);
    if (visible) setDraft(selected);
  }
  // Mirrors `draft` for the swipe and roll handlers, which outlive the render that made them.
  // A shared value rather than a ref, since the swipe handlers are built during render.
  const draftNow = useSharedValue<AvatarId>(selected);
  const rollTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const cardSize = Math.min(width - 120, 260);
  const tile = (width - 40 - GAP * (COLS - 1)) / COLS;

  const glow = useSharedValue(avatarBg(selected));
  const scale = useSharedValue(1);
  const tilt = useSharedValue(-4);

  useEffect(() => {
    if (!visible) return;
    draftNow.set(selected);
    glow.set(avatarBg(selected));
    return () => clearTimeout(rollTimer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const show = (id: AvatarId, { haptic = true } = {}) => {
    if (haptic) Haptics.selectionAsync();
    setDraft(id);
    draftNow.set(id);
    glow.set(withTiming(avatarBg(id), { duration: 260, easing: ease.out }));
    scale.set(withSequence(withTiming(0.9, { duration: 80 }), withSpring(1, { damping: 8, stiffness: 240 })));
    // The card wobbles the other way on every change.
    tilt.set(withSpring(tilt.get() > 0 ? -4 : 4, { damping: 7, stiffness: 160 }));
  };

  const step = (delta: number) => {
    const i = avatarIds.indexOf(draftNow.get());
    show(avatarIds[(i + delta + avatarIds.length) % avatarIds.length]!);
  };

  // Slot-machine roll: fast ticks that slow down, then a solid landing.
  const roll = () => {
    if (rolling) return;
    setRolling(true);
    const ticks = 9 + randomIndex(4);
    let n = 0;
    const tick = () => {
      const others = avatarIds.filter((id) => id !== draftNow.get());
      const next = others[randomIndex(others.length)]!;
      n += 1;
      const last = n >= ticks;
      show(next, { haptic: !last });
      if (last) {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        setRolling(false);
        return;
      }
      rollTimer.current = setTimeout(tick, 45 + n * n * 3);
    };
    tick();
  };

  const swipe = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy),
        onPanResponderRelease: (_e, g) => {
          if (g.dx <= -SWIPE) step(1);
          else if (g.dx >= SWIPE) step(-1);
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const glowStyle = useAnimatedStyle(() => ({ backgroundColor: glow.value }));
  const cardStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${tilt.value}deg` }, { scale: scale.value }],
  }));

  const index = avatarIds.indexOf(draft);
  const traits = avatars[draft].traits;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <View style={styles.root}>
        <Animated.View pointerEvents="none" style={[styles.glow, glowStyle]} />
        <View pointerEvents="none" style={styles.fade} />

        <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
          <GlassIconButton icon="close" accessibilityLabel={t('common.close')} onPress={onClose} />
          <Text style={styles.headerTitle}>{t('avatars.title')}</Text>
          <View style={styles.counter}>
            <Text style={styles.counterText}>
              {index + 1}/{avatarIds.length}
            </Text>
          </View>
        </View>

        <View style={styles.stage} {...swipe.panHandlers}>
          <Animated.View style={[styles.card, { width: cardSize + 24, backgroundColor: avatarBg(draft) }, cardStyle]}>
            <View style={styles.cardArt}>
              <AvatarArt id={draft} size={cardSize} />
            </View>
            <View style={styles.cardFooter}>
              <Text style={styles.cardName}>{avatarName(draft)}</Text>
              <Text style={styles.cardNo}>
                #{String(index + 1).padStart(2, '0')} / {String(avatarIds.length).padStart(2, '0')}
              </Text>
            </View>
          </Animated.View>

          <View style={styles.traits}>
            {traits.map((trait) => (
              <View key={trait} style={styles.trait}>
                <Text style={styles.traitText}>{t(trait)}</Text>
              </View>
            ))}
          </View>
        </View>

        <View style={styles.grid}>
          {avatarIds.map((id) => {
            const on = id === draft;
            return (
              <Pressable
                key={id}
                accessibilityRole="button"
                accessibilityLabel={avatarName(id)}
                accessibilityState={{ selected: on }}
                onPress={() => id !== draft && show(id)}
                style={({ pressed }) => [styles.tile, on && styles.tileOn, pressed && styles.pressed]}
              >
                <Avatar id={id} size={tile - 6} />
              </Pressable>
            );
          })}
        </View>

        <View style={[styles.footer, { paddingBottom: insets.bottom + 10 }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('avatars.roll')}
            onPress={roll}
            disabled={rolling}
            style={({ pressed }) => [styles.dice, (pressed || rolling) && styles.pressed]}
          >
            <Dice />
          </Pressable>
          <View style={styles.flex}>
            <PrimaryButton
              layout="center"
              label={t('avatars.set')}
              disabled={rolling}
              onPress={() => {
                onSelect(draft);
                onClose();
              }}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

/** Five-pip die face. */
function Dice() {
  const pip = (top: number, left: number) => <View key={`${top}-${left}`} style={[styles.pip, { top, left }]} />;
  return (
    <View style={styles.die}>
      {[
        [5, 5],
        [5, 17],
        [11, 11],
        [17, 5],
        [17, 17],
      ].map(([t, l]) => pip(t!, l!))}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  pressed: { opacity: 0.7 },
  glow: { position: 'absolute', top: 0, left: 0, right: 0, height: '62%', opacity: 0.55 },
  fade: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '62%',
    backgroundImage: 'linear-gradient(180deg, rgba(12,11,10,0.15) 0%, rgba(12,11,10,0.55) 55%, #0C0B0A 100%)',
  },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
  },
  headerTitle: {
    fontFamily: fonts.extrabold,
    fontSize: 18,
    letterSpacing: tracking(-2, 18),
    color: colors.fg,
  },
  counter: {
    minWidth: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  counterText: { fontFamily: fonts.bold, fontSize: 13, color: colors.fg },

  stage: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 22 },
  card: {
    borderRadius: 30,
    padding: 12,
    paddingBottom: 0,
    borderWidth: 3,
    borderColor: 'rgba(255,255,255,0.9)',
    boxShadow: '0 22px 50px rgba(0,0,0,0.55)',
  },
  cardArt: { borderRadius: 20, overflow: 'hidden', alignItems: 'center' },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    paddingTop: 8,
    paddingBottom: 12,
  },
  cardName: {
    fontFamily: fonts.extrabold,
    fontSize: 24,
    letterSpacing: tracking(-3, 24),
    color: '#fff',
    textShadowColor: 'rgba(0,0,0,0.35)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 0,
  },
  cardNo: {
    fontFamily: fonts.bold,
    fontSize: 12,
    letterSpacing: tracking(6, 12),
    color: 'rgba(255,255,255,0.85)',
  },
  traits: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, paddingHorizontal: 20 },
  trait: {
    height: 30,
    paddingHorizontal: 12,
    borderRadius: 15,
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  traitText: { fontFamily: fonts.semibold, fontSize: 13, letterSpacing: tracking(-0.3, 13), color: colors.subtle },

  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: GAP,
    paddingHorizontal: 20,
    paddingTop: 8,
  },
  tile: {
    padding: 0,
    borderRadius: 18,
    borderWidth: 3,
    borderColor: 'transparent',
  },
  tileOn: { borderColor: colors.goldSoft },

  footer: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingTop: 20 },
  dice: {
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.card2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  die: {
    width: 26,
    height: 26,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: colors.goldSoft,
    transform: [{ rotate: '-12deg' }],
  },
  pip: { position: 'absolute', width: 4, height: 4, borderRadius: 2, backgroundColor: colors.goldSoft, marginLeft: -2, marginTop: -2 },
});
