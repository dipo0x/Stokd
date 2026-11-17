// expo-screen-orientation is a native module. A dev build made before it was added doesn't have it,
// and importing it there throws at startup. Load it lazily so older builds keep running (they just
// can't rotate) and a rebuilt app gets the real thing.
type Mod = typeof import('expo-screen-orientation');

import { requireOptionalNativeModule } from 'expo';

let mod: Mod | null | undefined;

function load(): Mod | null {
  if (mod === undefined) {
    try {
      // Check for the native side first: requiring the JS wrapper without it logs an error.
      mod = requireOptionalNativeModule('ExpoScreenOrientation') ? (require('expo-screen-orientation') as Mod) : null;
    } catch {
      mod = null;
    }
  }
  return mod;
}

export function lockPortrait() {
  const m = load();
  return m?.lockAsync(m.OrientationLock.PORTRAIT_UP).catch(() => {});
}

export function lockLandscape() {
  const m = load();
  return m?.lockAsync(m.OrientationLock.LANDSCAPE).catch(() => {});
}

/** True when this build can really rotate the phone. */
export const canRotate = () => load() !== null;
