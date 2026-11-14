import AsyncStorage from '@react-native-async-storage/async-storage';

export type ChartType = 'area' | 'line' | 'candles';

export type ChartSettings = {
  type: ChartType;
  sma: boolean;
  ema: boolean;
  bollinger: boolean;
  rsi: boolean;
  grid: boolean;
  previousClose: boolean;
  /** Price axis in percent change from the first visible point instead of dollars. */
  percent: boolean;
};

export const DEFAULT_SETTINGS: ChartSettings = {
  type: 'area',
  sma: false,
  ema: false,
  bollinger: false,
  rsi: false,
  grid: true,
  previousClose: true,
  percent: false,
};

const KEY = 'stokd:chart-settings';

export async function loadChartSettings(): Promise<ChartSettings> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveChartSettings(s: ChartSettings) {
  AsyncStorage.setItem(KEY, JSON.stringify(s)).catch(() => {});
}

// ------------------------------------------------------------------ indicators

export const sma = (v: number[], n: number) =>
  v.map((_, i) => (i + 1 < n ? null : v.slice(i + 1 - n, i + 1).reduce((a, b) => a + b, 0) / n));

export function ema(v: number[], n: number) {
  const k = 2 / (n + 1);
  const out: (number | null)[] = [];
  let prev: number | null = null;
  v.forEach((x, i) => {
    if (i + 1 < n) return out.push(null);
    prev = prev == null ? v.slice(0, n).reduce((a, b) => a + b, 0) / n : x * k + prev * (1 - k);
    out.push(prev);
  });
  return out;
}

export function bollinger(v: number[], n: number, mult = 2) {
  const mid = sma(v, n);
  return mid.map((m, i) => {
    if (m == null) return null;
    const win = v.slice(i + 1 - n, i + 1);
    const sd = Math.sqrt(win.reduce((a, b) => a + (b - m) ** 2, 0) / n);
    return { mid: m, hi: m + mult * sd, lo: m - mult * sd };
  });
}

/** Wilder's RSI. */
export function rsi(v: number[], n = 14) {
  const out: (number | null)[] = v.map(() => null);
  if (v.length <= n) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= n; i++) {
    const d = v[i]! - v[i - 1]!;
    if (d >= 0) gain += d;
    else loss -= d;
  }
  gain /= n;
  loss /= n;
  const at = () => (loss === 0 ? 100 : 100 - 100 / (1 + gain / loss));
  out[n] = at();
  for (let i = n + 1; i < v.length; i++) {
    const d = v[i]! - v[i - 1]!;
    gain = (gain * (n - 1) + Math.max(d, 0)) / n;
    loss = (loss * (n - 1) + Math.max(-d, 0)) / n;
    out[i] = at();
  }
  return out;
}
