import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useMemo, useState } from 'react';
import { useNow } from './useNow';

type Sample = { t: number; cash: number; stocks: number };

const DAY = 86_400_000;
const KEEP = 30 * DAY;
const MIN_GAP = 5 * 60_000;
/** A rise in cash of at least this many dollars is treated as money coming in. */
const DEPOSIT_MIN = 1;

const keyOf = (address: string, network: string) => `stokd.worth.${network}.${address.toLowerCase()}`;

async function read(key: string): Promise<Sample[]> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Sample[]) : [];
  } catch {
    return [];
  }
}

/**
 * Net worth over the last 24 hours, built from the balance this phone saw each time the app loaded it.
 * Cash plus stock value, so a deposit moves the line up. `marks` are the points where cash rose,
 * i.e. money coming in; Today and P&L never use this and so never count deposits as profit.
 */
export function useNetWorthSeries(address: string | null | undefined, network: string, cash: number | null, stocks: number) {
  const [samples, setSamples] = useState<Sample[]>([]);

  useEffect(() => {
    if (!address || cash === null) return;
    let live = true;
    (async () => {
      const key = keyOf(address, network);
      let list = await read(key);
      const now = Date.now();
      const last = list[list.length - 1];
      const changed = !last || Math.abs(last.cash - cash) > 0.005 || Math.abs(last.stocks - stocks) > 0.005;
      if (!last || (changed && now - last.t >= 30_000) || now - last.t >= MIN_GAP) {
        list = [...list, { t: now, cash, stocks }].filter((s) => now - s.t < KEEP);
        AsyncStorage.setItem(key, JSON.stringify(list)).catch(() => {});
      }
      if (live) setSamples(list);
    })();
    return () => {
      live = false;
    };
  }, [address, network, cash, stocks]);

  // The day window slides with the clock, once a minute.
  const now = useNow();
  return useMemo(() => {
    // The newest point before the window starts anchors the left edge, so the line begins where the day began.
    const inDay = samples.filter((s) => now - s.t <= DAY);
    const before = [...samples].reverse().find((s) => now - s.t > DAY);
    const used = before ? [before, ...inDay] : inDay;
    if (used.length === 0) return { series: [] as number[], marks: [] as number[] };
    const series = used.map((s) => s.cash + s.stocks);
    const marks: number[] = [];
    used.forEach((s, i) => {
      if (i > 0 && s.cash - used[i - 1]!.cash >= DEPOSIT_MIN) marks.push(i);
    });
    // One lone sample is a flat line to now, which is honest: nothing has moved since we first looked.
    if (series.length === 1) series.push(series[0]!);
    return { series, marks };
  }, [samples, now]);
}
