/**
 * Locks Stokd the moment it goes to the background, so coming back always shows the lock screen (Face ID, or
 * the PIN). Locking on 'background' rather than 'inactive' means the Face ID sheet, Control Centre or a call
 * banner don't lock it; locking before the app is hidden also keeps balances out of the app-switcher picture.
 *
 * A cold launch is already gated by the Face ID check in onboarding, so this only covers coming back.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { hasSession } from './api';

/** `unlock` is the lock screen; `setup` asks for a new PIN (from Settings, cancellable). */
export type LockMode = { kind: 'open' } | { kind: 'unlock' } | { kind: 'setup'; cancellable: boolean };

let mode: LockMode = { kind: 'open' };
let signedIn = false;
const listeners = new Set<() => void>();

function set(next: LockMode) {
  mode = next;
  listeners.forEach((l) => l());
}

export const useLockMode = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => mode,
  );

export const unlockApp = () => set({ kind: 'open' });
/** Settings → Change PIN. */
export const openPinSetup = () => set({ kind: 'setup', cancellable: true });

/** Mounted once in the root layout. */
export function useAppLock() {
  useEffect(() => {
    const refresh = () => hasSession().then((s) => (signedIn = s));
    void refresh();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background' && mode.kind === 'open') {
        if (signedIn) set({ kind: 'unlock' });
        // Signed in since the last check (onboarding just finished): still lock, a moment later.
        else void hasSession().then((s) => s && mode.kind === 'open' && set({ kind: 'unlock' }));
      }
      if (state !== 'background') void refresh();
    });
    return () => sub.remove();
  }, []);
}
