import { DeviceMotion } from 'expo-sensors';
import { useEffect } from 'react';
import { useSharedValue, withSpring } from 'react-native-reanimated';

// Radians of phone roll/pitch that count as "fully tilted". About 25 degrees.
const RANGE = 0.45;
const SPRING = { damping: 18, stiffness: 140, mass: 0.6 };

/**
 * Follows the phone's tilt. Both values are -1..1: `x` is negative when the
 * phone is rolled to the left, `y` is negative when its top is tipped away.
 * Stays at 0 where there is no motion sensor (simulator, web).
 */
export function useTilt(enabled: boolean) {
  const x = useSharedValue(0);
  const y = useSharedValue(0);

  useEffect(() => {
    if (!enabled) {
      x.value = withSpring(0, SPRING);
      y.value = withSpring(0, SPRING);
      return;
    }

    let sub: { remove: () => void } | undefined;
    let cancelled = false;
    // Holding the phone a little tipped back is natural, so measure from where it starts.
    let baseBeta: number | null = null;

    (async () => {
      try {
        if (!(await DeviceMotion.isAvailableAsync())) return;
        // No permission request: tilt only needs the accelerometer and gyroscope, which iOS and Android
        // let apps read without asking. If a platform ever refuses, no events arrive and the card stays still.
        if (cancelled) return;
        DeviceMotion.setUpdateInterval(16);
        sub = DeviceMotion.addListener(({ rotation }) => {
          if (!rotation) return;
          baseBeta ??= rotation.beta;
          const nx = Math.max(-1, Math.min(1, rotation.gamma / RANGE));
          const ny = Math.max(-1, Math.min(1, (rotation.beta - baseBeta) / RANGE));
          x.value = withSpring(nx, SPRING);
          y.value = withSpring(ny, SPRING);
        });
      } catch {
        // No sensor or permission: the card just stays still.
      }
    })();

    return () => {
      cancelled = true;
      sub?.remove();
    };
  }, [enabled, x, y]);

  return { x, y };
}
