import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { fetchLive, type ChartPoint } from '@/lib/api';

const EVERY_MS = 4_000;

export type Live = {
  points: ChartPoint[] | null;
  price: number | null;
  /** Direction of the most recent change in price, for a brief colour flash. */
  tick: 'up' | 'down' | null;
};

/**
 * Polls the live Base price every few seconds while `enabled`, pausing while the app is in the
 * background or `paused` (a finger is on the chart). The chart only updates when something changed.
 */
export function useLive(address: string, enabled: boolean, paused = false): Live {
  const [live, setLive] = useState<Live>({ points: null, price: null, tick: null });
  const pausedRef = useRef(paused);
  useLayoutEffect(() => {
    pausedRef.current = paused;
  });

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    let clear: ReturnType<typeof setTimeout> | undefined;

    const tick = async () => {
      if (pausedRef.current || AppState.currentState !== 'active') return;
      try {
        const r = await fetchLive(address);
        if (!alive || !r.points) return;
        setLive((prev) => {
          const sameEnd = prev.points?.length === r.points!.length && prev.points.at(-1)?.t === r.points!.at(-1)?.t && prev.points.at(-1)?.v === r.points!.at(-1)?.v;
          if (sameEnd) return prev;
          const price = r.price ?? r.points!.at(-1)!.v;
          const dir = prev.price == null || price === prev.price ? null : price > prev.price ? 'up' : 'down';
          return { points: r.points, price, tick: dir ?? prev.tick };
        });
        clearTimeout(clear);
        clear = setTimeout(() => alive && setLive((p) => ({ ...p, tick: null })), 700);
      } catch {
        // A missed poll is fine; the next one catches up.
      }
    };

    tick();
    const id = setInterval(tick, EVERY_MS);
    return () => {
      alive = false;
      clearInterval(id);
      clearTimeout(clear);
    };
  }, [address, enabled]);

  return live;
}
