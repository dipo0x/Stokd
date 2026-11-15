import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, PanResponder, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

/**
 * Scrolls its children along forever, right to left, like a market ticker. The row is drawn twice
 * (three times if it's shorter than the screen) and slid by exactly one copy's width before
 * snapping back, so the loop has no seam. Chips inside stay tappable.
 */
export function Marquee({ children, speed = 38, gap = 8 }: { children: ReactNode; /** points per second */ speed?: number; gap?: number }) {
  const { width } = useWindowDimensions();
  const [copy, setCopy] = useState(0);
  const [still, setStill] = useState(false);
  const x = useSharedValue(0);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setStill).catch(() => {});
  }, []);

  const wrap = useCallback((v: number) => (copy ? ((v % copy) - copy) % copy : 0), [copy]);

  /** Keep sliding from wherever it is now, so a drag hands control back smoothly. */
  const run = useCallback(() => {
    if (!copy || still) return;
    const from = wrap(x.value);
    x.value = from;
    x.value = withTiming(-copy, { duration: ((copy + from) / speed) * 1000, easing: Easing.linear }, (done) => {
      if (done) {
        x.value = 0;
        x.value = withRepeat(withTiming(-copy, { duration: (copy / speed) * 1000, easing: Easing.linear }), -1, false);
      }
    });
  }, [copy, speed, still, wrap, x]);

  useEffect(() => {
    cancelAnimation(x);
    x.value = 0;
    run();
    return () => cancelAnimation(x);
  }, [run, x]);

  const start = useRef(0);
  const pan = useMemo(
    () =>
      PanResponder.create({
        // Only take over for a sideways drag, so taps on chips still work.
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 6 && Math.abs(g.dx) > Math.abs(g.dy),
        onPanResponderGrant: () => {
          cancelAnimation(x);
          start.current = x.value;
        },
        onPanResponderMove: (_, g) => {
          x.value = wrap(start.current + g.dx);
        },
        onPanResponderRelease: () => run(),
        onPanResponderTerminate: () => run(),
      }),
    [run, wrap, x],
  );

  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  const copies = copy > 0 && copy < width ? 3 : 2;

  return (
    <View style={styles.clip} {...pan.panHandlers}>
      <Animated.View style={[styles.row, style]}>
        {Array.from({ length: copies }, (_, i) => (
          <View
            key={i}
            style={[styles.copy, { gap, paddingRight: gap }]}
            onLayout={i === 0 ? (e) => setCopy(Math.round(e.nativeEvent.layout.width)) : undefined}
            importantForAccessibility={i === 0 ? 'auto' : 'no-hide-descendants'}
            accessibilityElementsHidden={i !== 0}
          >
            {children}
          </View>
        ))}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
  row: { flexDirection: 'row', alignSelf: 'flex-start' },
  copy: { flexDirection: 'row' },
});
