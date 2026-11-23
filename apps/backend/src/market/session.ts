/**
 * Whether US shares are trading right now, how far a token's price may sit from Stokd's reference, and when
 * Stokd pauses buying.
 *
 * While shares trade (pre-market, regular hours, after-hours), Stokd's reference is the share's live last sale,
 * so a token priced more than 3% away is off. While they don't (nights, weekends, NYSE holidays), the reference
 * is frozen at the last close but tokens keep trading 24/7, and market makers price in where they expect the
 * next open and widen their spreads. Then 6% is allowed: wider than the usual drift, still tight enough that
 * nobody is offered an overpriced token.
 *
 * Buying pauses over every weekend and NYSE holiday, at fixed times in New York: from 7pm on the last trading
 * day before it (noon on a 1pm early-close day) until 4am on the next trading day, when pre-market opens. Ondo
 * closes at 7:59pm, so an Ondo order started before the pause has an hour to finish its swap, and nobody's
 * USDC is left waiting on Solana through a weekend. Selling, and bringing USDC back, are never paused.
 */
import { addDays, EARLY_CLOSE, nyParts, ondoSession, tradingDay } from '../equivalents/hours.js';
import { HttpError } from '../http.js';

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

/** New York minutes past midnight: the pause starts, starts on an early-close day, and ends. */
const PAUSE_FROM = 19 * 60;
const EARLY_PAUSE_FROM = 12 * 60;
const RESUME_AT = 4 * 60;

/** True while Stokd doesn't take buys: a weekend or NYSE holiday, and the hours either side of it. */
export function buyingPaused(at = new Date()): boolean {
  const { date, minutes } = nyParts(at);
  if (!tradingDay(date)) return true;
  if (minutes < RESUME_AT && !tradingDay(addDays(date, -1))) return true;
  if (EARLY_CLOSE.has(date) && minutes >= EARLY_PAUSE_FROM) return true;
  return minutes >= PAUSE_FROM && !tradingDay(addDays(date, 1));
}

/** When buying opens again after `at`, or null when it isn't paused. Always on a whole hour. */
export function buyingResumesAt(at = new Date()): Date | null {
  if (!buyingPaused(at)) return null;
  // New York is a whole number of hours from UTC, so 4am there is a whole UTC hour. A long weekend is 4 days.
  const start = Math.ceil(at.getTime() / 3_600_000) * 3_600_000;
  for (let t = start; t < start + 7 * 86_400_000; t += 3_600_000) {
    if (!buyingPaused(new Date(t))) return new Date(t);
  }
  return null;
}

/** What a quote tells the app about buying, so it can say so before anyone presses Buy. */
export function buyingState(at = new Date()) {
  const paused = buyingPaused(at);
  return { buyingPaused: paused, buyingResumesAt: paused ? (buyingResumesAt(at)?.toISOString() ?? null) : null };
}

const RESUME_LABEL = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'long', hour: 'numeric', minute: '2-digit' });

/** Refuses a buy while buying is paused. Every endpoint that builds a buy calls it; sells never do. */
export function assertBuyingOpen(at = new Date()): void {
  if (!buyingPaused(at)) return;
  const resumes = buyingResumesAt(at);
  const when = resumes ? ` It opens again ${RESUME_LABEL.format(resumes)} New York time.` : '';
  throw new HttpError(
    409,
    'buying_paused',
    `Buying is paused while US markets are closed for the weekend or a holiday.${when} Selling still works.`,
    { resumesAt: resumes?.toISOString() ?? null },
  );
}
