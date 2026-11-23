/**
 * Whether US shares are trading right now, and how far a token's price may sit from Stokd's reference.
 *
 * While shares trade (pre-market, regular hours, after-hours), Stokd's reference is the share's live last sale,
 * so a token priced more than 3% away is off. While they don't (nights, weekends, NYSE holidays), the reference
 * is frozen at the last close but tokens keep trading 24/7, and market makers price in where they expect the
 * next open and widen their spreads. Then 6% is allowed: wider than the usual drift, still tight enough that
 * nobody is offered an overpriced token.
 */
import { ondoSession } from '../equivalents/hours.js';

/** Percent a price may be from the reference while US shares trade. */
export const OPEN_TOLERANCE_PCT = 3;
/** Percent a price may be from the reference while they don't (the reference is the last close). */
export const CLOSED_TOLERANCE_PCT = 6;

/** True during pre-market, regular hours and after-hours on a trading day (4am to 8pm New York time). */
export function sharesTrading(at = new Date()): boolean {
  const s = ondoSession(at);
  return s === 'pre' || s === 'core' || s === 'post';
}

/** How far, in percent, a price may be from Stokd's reference at `at`. */
export function tolerancePct(at = new Date()): number {
  return sharesTrading(at) ? OPEN_TOLERANCE_PCT : CLOSED_TOLERANCE_PCT;
}
