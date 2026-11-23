import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { pingStock } from '@/lib/api';

const KEY = 'stokd:viewer-id';
let cached: string | null = null;

/** A random id per install, so one phone counts once however often it opens the page. */
async function viewerId() {
  if (cached) return cached;
  try {
    cached = await AsyncStorage.getItem(KEY);
    if (!cached) {
      cached = `v-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
      await AsyncStorage.setItem(KEY, cached);
    }
  } catch {
    cached ??= `v-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
  }
  return cached;
}

/**
 * How many people have this stock open right now, including you. Pings while the page is on screen.
 * Off (null) for a stock page the server doesn't count, such as one opened by Solana mint.
 */
export function useWatching(address: string, enabled = true) {
  const [watching, setWatching] = useState<number | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    let timer: ReturnType<typeof setInterval> | null = null;
    let id = '';

    const beat = () => {
      if (!id || AppState.currentState !== 'active') return;
      pingStock(address, id)
        .then((r) => alive && setWatching(r.watching))
        .catch(() => {});
    };

    viewerId().then((v) => {
      if (!alive) return;
      id = v;
      beat();
      timer = setInterval(beat, 20_000);
    });

    return () => {
      alive = false;
      if (timer) clearInterval(timer);
      if (id) pingStock(address, id, true).catch(() => {});
    };
  }, [address, enabled]);

  return enabled ? watching : null;
}
