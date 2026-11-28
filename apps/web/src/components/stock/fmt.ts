/** Formatting for the stock terminal. Every helper prints a dash for a missing value; nothing is invented. */

import { createElement, Fragment, type ReactNode } from 'react';
import type { T } from '@/lib/i18n';

export const DASH = '—';

export const usd = (v: number | null | undefined, digits = 2) =>
  v == null || !Number.isFinite(v) ? DASH : `$${v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;

/** Prices: two decimals above $1, more below so small moves still read. */
export const price = (v: number | null | undefined) => (v == null ? DASH : usd(v, Math.abs(v) >= 1 ? 2 : 4));

/** $3.87T, $302.97B, $7.92M, $48.2K. */
export function bigUsd(v: number | null | undefined) {
  if (v == null || !Number.isFinite(v)) return DASH;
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
  v == null || !Number.isFinite(v) ? DASH : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(digits)}%`;

export const signedUsd = (v: number | null | undefined, digits = 2) =>
  v == null || !Number.isFinite(v) ? DASH : `${v > 0 ? '+' : v < 0 ? '−' : ''}$${Math.abs(v).toFixed(digits)}`;

export const ratio = (v: number | null | undefined) => (v == null ? DASH : v.toFixed(2));

export const pctOf = (part: number | null | undefined, whole: number | null | undefined) => (part != null && whole ? (part / whole) * 100 : null);

export const tone = (v: number | null | undefined) => (v == null ? 'mute' : v >= 0 ? 'up' : 'down');

export const longDate = (iso: string | null | undefined, locale: string) =>
  iso ? new Date(iso).toLocaleDateString(locale, { month: 'short', day: 'numeric', year: 'numeric' }) : DASH;

/** "Q2 '26" from a fiscal quarter's last day. */
export function quarterLabel(end: string, t: T) {
  const d = new Date(`${end}T12:00:00Z`);
  return t('stock.fin.quarter', { q: Math.floor(d.getUTCMonth() / 3) + 1, yy: String(d.getUTCFullYear()).slice(2) });
}

/** Unix seconds (or ms) to ms. */
export const ms = (t: number) => (t < 1e12 ? t * 1000 : t);

/** "Nov 13, 2026, 4:00 PM" in New York time, in the reader's language. */
export function marketTime(t: number, locale: string, withDate = true) {
  return new Date(ms(t)).toLocaleString(locale, {
    timeZone: 'America/New_York',
    ...(withDate && { month: 'short', day: 'numeric', year: 'numeric' }),
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** "12s ago", "4m ago", "3h ago", "2d ago". */
export function agoShort(iso: string, t: T, now = Date.now()) {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 60) return t('stock.time.agoS', { n: s });
  if (s < 3600) return t('stock.time.agoM', { n: Math.floor(s / 60) });
  if (s < 86_400) return t('stock.time.agoH', { n: Math.floor(s / 3600) });
  return t('stock.time.agoD', { n: Math.floor(s / 86_400) });
}

/** "2d left", "5h left", "12m left", or "ended": time until a deadline. */
export function leftShort(iso: string, t: T) {
  const left = new Date(iso).getTime() - Date.now();
  if (left <= 0) return t('stock.time.ended');
  const h = Math.floor(left / 3.6e6);
  if (h >= 48) return t('stock.time.leftD', { n: Math.floor(h / 24) });
  if (h >= 1) return t('stock.time.leftH', { n: h });
  return t('stock.time.leftM', { n: Math.max(1, Math.floor(left / 6e4)) });
}

/**
 * A translated sentence with elements inside it: rich(t('stock.header.watching'), { n: <b>3</b> }).
 * Call t without vars so the {placeholders} survive, then each one is swapped for its element.
 */
export function rich(text: string, parts: Record<string, ReactNode>): ReactNode[] {
  return text.split(/(\{\w+\})/).map((piece, i) => {
    const name = /^\{(\w+)\}$/.exec(piece)?.[1];
    return createElement(Fragment, { key: i }, name && name in parts ? parts[name] : piece);
  });
}

export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/** A stock keyed by its Solana mint (a stock not on Base at all) rather than a 0x token on Base. */
export const isMint = (id: string) => !id.startsWith('0x');

/** CRCLc -> CRCL: the stock's own ticker, without the token suffix. */
export const tickerOf = (symbol: string) => symbol.replace(/c$/, '');

// ---------------------------------------------------------------- amounts (base units, never floats on the way in)

export const USDC_DECIMALS = 6;

/** "12.5" -> 12_500_000n for 6 decimals. Empty or "." is 0. */
export function toUnits(text: string, decimals: number): bigint {
  const clean = text.replace(/[^0-9.]/g, '');
  const [whole = '', frac = ''] = clean.split('.');
  const padded = (frac + '0'.repeat(decimals)).slice(0, decimals);
  return BigInt(whole || '0') * 10n ** BigInt(decimals) + BigInt(padded || '0');
}

export const fromUnits = (units: bigint | string, decimals: number) => Number(BigInt(units)) / 10 ** decimals;

/** Token amounts: 0.0652, 1.25, 12.4. */
export function tokenAmount(v: number) {
  if (v === 0) return '0';
  if (v >= 100) return v.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (v >= 1) return v.toLocaleString('en-US', { maximumFractionDigits: 4 });
  return v.toLocaleString('en-US', { maximumSignificantDigits: 3, maximumFractionDigits: 6 });
}

const VENUES: Record<string, string> = { aero: 'Aerodrome', aerodrome: 'Aerodrome', aerocl: 'Aerodrome', uniswap: 'Uniswap', uni: 'Uniswap' };

/** "aerocl" -> "Aerodrome". Unknown venue names are shown as given, capitalised. */
export function venueName(raw: string) {
  const key = raw.toLowerCase().replace(/[^a-z]/g, '');
  const hit = Object.entries(VENUES).find(([k]) => key.startsWith(k));
  return hit ? hit[1] : raw.charAt(0).toUpperCase() + raw.slice(1);
}

/** Whether the US stock market is open right now (regular hours, weekdays, New York time). */
export function usMarketOpen(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: 'numeric', hour12: false }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const minutes = (Number(get('hour')) % 24) * 60 + Number(get('minute'));
  return !['Sat', 'Sun'].includes(get('weekday')) && minutes >= 570 && minutes < 960;
}

export const basescan = {
  tx: (h: string) => `https://basescan.org/tx/${h}`,
  address: (a: string) => `https://basescan.org/address/${a}`,
  token: (a: string) => `https://basescan.org/token/${a}`,
};

/** When buying opens again after a weekend or holiday pause, in the viewer's own time zone ("Monday 10:00 AM"). */
export const resumeTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString(undefined, { weekday: 'long', hour: 'numeric', minute: '2-digit' }) : 'Monday 4:00 AM New York time';
