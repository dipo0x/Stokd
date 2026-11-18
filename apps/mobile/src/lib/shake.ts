import { requireOptionalNativeModule } from 'expo';
import { useEffect, useLayoutEffect, useRef } from 'react';

const THRESHOLD = 2.3; // g, above resting 1g
const COOLDOWN = 900;

/**
 * Calls `onShake` when the phone is shaken. Needs the accelerometer's native module, which a build made
 * before expo-sensors was added doesn't have; there it quietly does nothing.
 */
export function useShake(onShake: () => void) {
  const cb = useRef(onShake);
  useLayoutEffect(() => {
    cb.current = onShake;
  });

  useEffect(() => {
    if (!requireOptionalNativeModule('ExponentAccelerometer')) return;
    let sub: { remove: () => void } | undefined;
    let last = 0;
    try {
      const { Accelerometer } = require('expo-sensors') as typeof import('expo-sensors');
      Accelerometer.setUpdateInterval(100);
      sub = Accelerometer.addListener(({ x, y, z }) => {
        const g = Math.sqrt(x * x + y * y + z * z);
        const now = Date.now();
        if (g > THRESHOLD && now - last > COOLDOWN) {
          last = now;
          cb.current();
        }
      });
    } catch {
      // No sensor: shaking just doesn't do anything.
    }
    return () => sub?.remove();
  }, []);
}
