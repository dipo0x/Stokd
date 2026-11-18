import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { PanResponder, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, {
  Extrapolation,
  cancelAnimation,
  interpolate,
  useDerivedValue,
  type SharedValue,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useT } from '@/lib/i18n';

/** What a sheet's content is handed: close, how far it is pulled up (0 resting, 1 full screen), and the spare height at full. */
export type SheetApi = { close: () => void; expand: SharedValue<number>; extra: number };

const SPRING = { damping: 26, stiffness: 260, mass: 0.9 };

/**
 * A bottom sheet you can drag. It opens at the height of its content; pull the handle (or the top
 * of the sheet) up to take over the whole screen, up to the Dynamic Island, and pull down to shrink
 * it back or close it. Tap outside, or call `close`, to dismiss.
 */
export function DragSheet({
  children,
  footer,
  background = '#0B0B0A',
  topPadding = 10,
}: {
  children: (api: SheetApi) => ReactNode;
  /** Sits under the content at rest and slides to the bottom of the screen as the sheet is pulled up. */
  footer?: (api: SheetApi) => ReactNode;
  background?: string;
  topPadding?: number;
}) {
  const t = useT();
  const { height: screenH } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [contentH, setContentH] = useState(0);

  // 0 = full screen, `rest` = sitting at content height, screenH = gone.
  const ty = useSharedValue(screenH);
  const rest = Math.max(0, screenH - contentH);
  const restSv = useSharedValue(rest);
  const mode = useRef<'rest' | 'full'>('rest');
  const opened = useRef(false);

  const leave = useCallback(() => {
    if (router.canGoBack()) router.back();
  }, []);

  const close = useCallback(() => {
    cancelAnimation(ty);
    ty.value = withTiming(screenH, { duration: 220 }, (done) => {
      if (done) runOnJS(leave)();
    });
  }, [leave, screenH, ty]);

  // Slide up once the content has been measured; follow it if the content grows or shrinks.
  useEffect(() => {
    if (!contentH) return;
    restSv.value = rest;
    if (!opened.current) {
      opened.current = true;
      ty.value = screenH;
      ty.value = withSpring(rest, SPRING);
    } else if (mode.current === 'rest') {
      ty.value = withSpring(rest, SPRING);
    }
  }, [contentH, rest, restSv, screenH, ty]);

  const snap = (to: 'full' | 'rest' | 'gone') => {
    Haptics.selectionAsync();
    if (to === 'gone') return close();
    mode.current = to;
    ty.value = withSpring(to === 'full' ? 0 : rest, SPRING);
  };

  const start = useRef(0);
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 6 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderGrant: () => {
          cancelAnimation(ty);
          start.current = ty.value;
        },
        onPanResponderMove: (_, g) => {
          ty.value = Math.min(screenH, Math.max(0, start.current + g.dy));
        },
        onPanResponderRelease: (_, g) => {
          const y = ty.value;
          // A flick decides; otherwise the nearest of full, rest, gone.
          if (g.vy < -0.9) return snap('full');
          if (g.vy > 0.9) return snap(y < rest * 0.5 || mode.current === 'full' ? 'rest' : 'gone');
          const stops: [number, 'full' | 'rest' | 'gone'][] = [
            [0, 'full'],
            [rest, 'rest'],
            [screenH, 'gone'],
          ];
          const nearest = stops.reduce((a, b) => (Math.abs(b[0] - y) < Math.abs(a[0] - y) ? b : a));
          // Dragging down past the resting spot only closes after a decent pull.
          if (nearest[1] === 'gone' && y < rest + contentH * 0.35) return snap('rest');
          snap(nearest[1]);
        },
        onPanResponderTerminate: () => snap(ty.value < rest / 2 ? 'full' : 'rest'),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rest, screenH, contentH],
  );

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: ty.value }],
    borderTopLeftRadius: interpolate(ty.value, [0, 60], [0, 34], Extrapolation.CLAMP),
    borderTopRightRadius: interpolate(ty.value, [0, 60], [0, 34], Extrapolation.CLAMP),
  }));
  const scrimStyle = useAnimatedStyle(() => ({
    opacity: interpolate(ty.value, [restSv.value, screenH], [1, 0], Extrapolation.CLAMP),
  }));
  // When full screen, push the content below the Dynamic Island.
  const bodyStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: interpolate(ty.value, [0, Math.max(restSv.value, 1)], [insets.top, 0], Extrapolation.CLAMP) }],
  }));

  // The footer travels from just under the content to the bottom edge as the sheet fills the screen.
  const expand = useDerivedValue(() => interpolate(ty.value, [Math.max(restSv.value, 1), 0], [0, 1], Extrapolation.CLAMP));
  const api: SheetApi = { close, expand, extra: Math.max(0, screenH - contentH - insets.top) };
  const footerStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateY: interpolate(
          ty.value,
          [0, Math.max(restSv.value, 1)],
          [Math.max(0, screenH - contentH - insets.top), 0],
          Extrapolation.CLAMP,
        ),
      },
    ],
  }));

  return (
    <View style={styles.root}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.scrim, scrimStyle]}>
        <Pressable accessibilityLabel={t('common.close')} style={StyleSheet.absoluteFill} onPress={close} />
      </Animated.View>
      <Animated.View style={[styles.sheet, { height: screenH, backgroundColor: background }, sheetStyle]}>
        <Animated.View style={bodyStyle}>
          <View
            onLayout={(e) => {
              // While pulled up the content spreads out, which would change this height and move the
              // resting spot under the finger. Only measure when the sheet is at rest.
              if (opened.current && (mode.current === 'full' || ty.value < restSv.value - 1)) return;
              setContentH(Math.ceil(e.nativeEvent.layout.height));
            }}
            style={{ paddingTop: topPadding }}
          >
            {/* The handle and everything beside it answers to the drag. */}
            <View {...pan.panHandlers} style={styles.handleZone}>
              <View style={styles.grab} />
            </View>
            {children(api)}
            {footer && <Animated.View style={footerStyle}>{footer(api)}</Animated.View>}
          </View>
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scrim: { backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: { position: 'absolute', left: 0, right: 0, top: 0, overflow: 'hidden' },
  handleZone: { height: 28, alignItems: 'center', justifyContent: 'flex-start' },
  grab: { width: 40, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.28)' },
});
