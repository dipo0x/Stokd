import type { PriceInfo } from './api';
import type { Key, Vars } from './i18n';

type T = (key: Key, vars?: Vars) => string;

/**
 * The small source label under a price: what the number is and when it is from. Kept in step with
 * apps/web/src/lib/priceSource.ts.
 *
 *   Chainlink NAV · 15:59 ET          Pool price · 21:04 ET          NYSE last sale × 1.02 · Closed
 *   Share price · Nasdaq last sale · Pre-market 07:12 ET   (never issued: the share, not a token)
 */
type P = Pick<PriceInfo, 'source' | 'updatedAt'> & Partial<Pick<PriceInfo, 'exchange' | 'multiplier' | 'marketStatus' | 'hasTime' | 'basis'>>;

/** 14:05 in New York, 24-hour. */
export function etClock(iso: string): string | null {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toLocaleTimeString('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hour12: false });
}

/** "8" for a whole multiplier, else two places ("1.02"). */
export const multiplierText = (m: number) => (Number.isInteger(m) ? String(m) : m.toFixed(2));

const hasMultiplier = (m: number | undefined) => m != null && Math.abs(m - 1) > 0.00005;

/** What the price is. Null when the server didn't say (an older server). */
export function priceSourceName(p: P, t: T, opts: { notIssued?: boolean } = {}): string | null {
  switch (p.source) {
    case 'chainlink':
      return t('price.chainlink');
    case 'pool':
      return t('price.pool');
    case 'jupiter':
      return t('price.solana');
    case 'nasdaq': {
      const exchange = p.exchange || 'Nasdaq';
      if (opts.notIssued || p.basis === 'share') return t('price.shareLastSale', { exchange });
      return hasMultiplier(p.multiplier) ? t('price.lastSaleX', { exchange, m: multiplierText(p.multiplier!) }) : t('price.lastSale', { exchange });
    }
    default:
      return null;
  }
}

/** When it is from: a New York time, the session, or "Closed". */
export function priceWhen(p: P, t: T): string | null {
  if (p.source === 'jupiter') return null;
  const time = etClock(p.updatedAt);
  if (p.source === 'nasdaq') {
    if (p.marketStatus === 'closed' || p.hasTime === false) return t('price.closed');
    if (!time) return null;
    if (p.marketStatus === 'pre') return t('price.preMarket', { time });
    if (p.marketStatus === 'after') return t('price.afterHours', { time });
    return t('price.timeET', { time });
  }
  // Chainlink holds its last value while the market is shut.
  if (p.source === 'chainlink' && p.marketStatus === 'closed') return t('price.closed');
  return time ? t('price.timeET', { time }) : null;
}

/** Both, joined: "NYSE last sale × 1.02 · 15:59 ET". */
export function priceSourceText(p: P | null | undefined, t: T, opts: { notIssued?: boolean } = {}): string | null {
  if (!p) return null;
  const name = priceSourceName(p, t, opts);
  if (!name) return null;
  const when = priceWhen(p, t);
  return when ? `${name} · ${when}` : name;
}

/** The hover text that says what kind of number it is. */
export function priceSourceTitle(p: P | null | undefined, t: T, opts: { notIssued?: boolean } = {}): string | undefined {
  if (p?.source !== 'nasdaq') return undefined;
  return opts.notIssued || p.basis === 'share' ? t('price.underlyingTitle') : t('price.estimateTitle');
}

/** The chart's source line when it isn't the Chainlink feed: the token's pool, or the underlying share. */
export function chartSourceText(c: { source?: 'chainlink' | 'pool' | 'nasdaq' | 'history' | null; basis?: 'token' | 'share' } | null | undefined, t: T, multiplier = 1): string | null {
  if (c?.source === 'pool') return t('chart.sourcePool');
  if (c?.source === 'history') return c.basis !== 'share' && hasMultiplier(multiplier) ? t('chart.sourceHistoryX', { m: multiplierText(multiplier) }) : t('chart.sourceHistory');
  if (c?.source === 'nasdaq') return c.basis !== 'share' && hasMultiplier(multiplier) ? t('chart.sourceShareX', { m: multiplierText(multiplier) }) : t('chart.sourceShare');
  return null;
}
