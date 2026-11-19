/** Formatting for the stock page. Every helper prints an en dash for a missing value. */

import { t, intlTag } from '@/lib/i18n';

const DASH = '—';

export const usd = (v: number | null | undefined, digits = 2) =>
  v == null ? DASH : `$${v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;

/** $3.87T, $302.97B, $7.92M, $48.2K. */
export function bigUsd(v: number | null | undefined) {
  if (v == null) return DASH;
  const sign = v < 0 ? '−' : '';
  const a = Math.abs(v);
  if (a >= 1e12) return `${sign}$${(a / 1e12).toFixed(2)}T`;
  if (a >= 1e9) return `${sign}$${(a / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(2)}M`;
  if (a >= 1e3) return `${sign}$${(a / 1e3).toFixed(1)}K`;
  return `${sign}$${a.toFixed(2)}`;
}

/** 24.1B, 42,000. */
export function bigNumber(v: number | null | undefined) {
  if (v == null) return DASH;
  if (v >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
  return Math.round(v).toLocaleString('en-US');
}

export const signedPct = (v: number | null | undefined, digits = 2) =>
  v == null ? DASH : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(digits)}%`;

export const signedUsd = (v: number | null | undefined) =>
  v == null ? DASH : `${v > 0 ? '+' : v < 0 ? '−' : ''}$${Math.abs(v).toFixed(2)}`;

export const ratio = (v: number | null | undefined) => (v == null ? DASH : v.toFixed(2));

export const pctOf = (part: number | null | undefined, whole: number | null | undefined) =>
  part != null && whole ? (part / whole) * 100 : null;

export const longDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString(intlTag(), { month: 'short', day: 'numeric', year: 'numeric' }) : DASH;

/** "Q2 '26" from a fiscal quarter's last day, by calendar quarter of that day. */
export function quarterLabel(end: string) {
  const d = new Date(`${end}T12:00:00Z`);
  return t('stocks.quarter', { q: Math.floor(d.getUTCMonth() / 3) + 1, yy: String(d.getUTCFullYear()).slice(2) });
}

/** "Nov 13, 4:00 PM" in New York time, for chart scrubbing and the quote timestamp. */
export function marketTime(unixSeconds: number, withDate = true) {
  return new Date(unixSeconds * 1000).toLocaleString(intlTag(), {
    timeZone: 'America/New_York',
    ...(withDate && { month: 'short', day: 'numeric' }),
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** "3h ago", "2d ago". */
export function ago(iso: string) {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 3600) return t('stocks.ago.m', { n: Math.max(1, Math.round(s / 60)) });
  if (s < 86_400) return t('stocks.ago.h', { n: Math.round(s / 3600) });
  return t('stocks.ago.d', { n: Math.round(s / 86_400) });
}
