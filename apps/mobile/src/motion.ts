import { useEffect } from 'react';
import {
  cancelAnimation,
  Easing,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
  type WithTimingConfig,
} from 'react-native-reanimated';

// Easing curves used by the Figma keyframe tracks.
export const ease = {
  out: Easing.bezier(0, 0, 0.58, 1),
  outBack: Easing.bezier(0.45, 1.45, 0.8, 1),
  inOut: Easing.bezier(0.42, 0, 0.58, 1),
  linear: Easing.linear,
};

/**
 * One Figma keyframe: [time in seconds, value, easing into this keyframe].
 * Values are offsets from the layer's resting state, as Figma stores them.
 */
export type Keyframe = readonly [number, number, WithTimingConfig['easing']?];

function play(keyframes: readonly Keyframe[]) {
  const steps = keyframes.slice(1).map((k, i) =>
    withTiming(k[1], {
      duration: (k[0] - keyframes[i][0]) * 1000,
      easing: k[2] ?? ease.out,
    }),
  );
  const body = steps.length > 1 ? withSequence(...steps) : steps[0];
  return keyframes[0][0] > 0 ? withDelay(keyframes[0][0] * 1000, body) : body;
}

/**
 * Plays a keyframe track whenever `active` turns true, and resets it when it
 * turns false. `loop` keyframes (times relative to their own start) repeat
 * forever once the intro finishes.
 */
export function useKeyframes(
  keyframes: readonly Keyframe[],
  active: boolean,
  loop?: readonly Keyframe[],
) {
  const value = useSharedValue(keyframes[0][1]);

  useEffect(() => {
    cancelAnimation(value);
    value.value = keyframes[0][1];
    if (!active) return;
    const intro = play(keyframes);
    value.value = loop ? withSequence(intro, withRepeat(play(loop), -1)) : intro;
    // Tracks are static design data; only replay on activation changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  return value;
}
