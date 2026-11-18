import { en } from './i18n/en';
import type { T } from './i18n';

const enT: T = (k, v) => (v ? en[k].replace(/\{(\w+)\}/g, (m, x: string) => (x in v ? String(v[x]) : m)) : en[k]);

export const usdc = (base: string | number | bigint, digits = 2) =>
  (Number(base) / 1e6).toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: digits, maximumFractionDigits: digits });

export const usd = (n: number | null | undefined, digits = 2) =>
  n == null ? '–' : n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: digits, maximumFractionDigits: digits });

export const compact = (n: number | null | undefined) =>
  n == null ? '–' : new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 }).format(n);

export const pct = (n: number | null | undefined) => (n == null ? '–' : `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`);

export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/** "11h left", "ended": words from the caller's t, so they follow the chosen language (English if no t is passed). */
export function timeLeft(iso: string, t: T = enT) {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return t('time.ended');
  const h = Math.floor(ms / 3.6e6);
  if (h >= 48) return t('time.daysLeft', { n: Math.floor(h / 24) });
  if (h >= 1) return t('time.hoursLeft', { n: h });
  return t('time.minutesLeft', { n: Math.max(1, Math.floor(ms / 6e4)) });
}
