import { describe, expect, it } from 'vitest';

import { judgeRoute, ROUTE_TOLERANCE } from '../../src/market/routeCheck.js';
import {
  assertBuyingOpen,
  buyingPaused,
  buyingResumesAt,
  CLOSED_TOLERANCE_PCT,
  marketSession,
  marketState,
  OPEN_TOLERANCE_PCT,
  sharesTrading,
  tolerancePct,
} from '../../src/market/session.js';

describe('US share session and price tolerance', () => {
  it('is 3% while shares trade: pre-market, regular hours, after-hours', () => {
    for (const at of ['2026-11-24T12:00:00Z', '2026-11-24T15:00:00Z', '2026-11-24T22:00:00Z']) {
      expect(sharesTrading(new Date(at)), at).toBe(true);
      expect(tolerancePct(new Date(at)), at).toBe(OPEN_TOLERANCE_PCT);
    }
  });

  it('is 6% while they do not: weekend, overnight, NYSE holiday', () => {
    for (const at of [
      '2026-11-21T17:00:00Z', // Saturday noon New York
      '2026-11-22T22:00:00Z', // Sunday 5pm New York
      '2026-11-25T02:00:00Z', // Tuesday 9pm New York (Ondo's overnight session, Nasdaq closed)
      '2026-11-26T16:00:00Z', // Thanksgiving
    ]) {
      expect(sharesTrading(new Date(at)), at).toBe(false);
      expect(tolerancePct(new Date(at)), at).toBe(CLOSED_TOLERANCE_PCT);
    }
  });

  it('judgeRoute takes the wider tolerance when given it, and only against a reference', () => {
    // 4.5% over a $200 last close: off with the default, a market with the closed-market tolerance.
    expect(judgeRoute({ kyber: 209 }, 200).ok).toBe(false);
    expect(judgeRoute({ kyber: 209 }, 200, CLOSED_TOLERANCE_PCT / 100)).toMatchObject({ ok: true, via: ['kyber'] });
    // Still refused past 6%: an overpriced token is never offered.
    expect(judgeRoute({ kyber: 213 }, 200, CLOSED_TOLERANCE_PCT / 100)).toMatchObject({ ok: false, reason: 'off_reference' });
    // Two routers agreeing with each other (no reference) keep the tight check.
    expect(judgeRoute({ kyber: 209, velora: 200 }, null, CLOSED_TOLERANCE_PCT / 100)).toMatchObject({ ok: false, reason: 'routers_disagree' });
    expect(ROUTE_TOLERANCE).toBe(OPEN_TOLERANCE_PCT / 100);
  });

  it('pauses buying from 7pm New York on Friday until 4am Monday', () => {
    // EST in late November: New York is UTC-5.
    expect(buyingPaused(new Date('2026-11-20T23:59:00Z'))).toBe(false); // Friday 6:59pm
    expect(buyingPaused(new Date('2026-11-21T00:00:00Z'))).toBe(true); // Friday 7pm
    expect(buyingPaused(new Date('2026-11-21T17:00:00Z'))).toBe(true); // Saturday
    expect(buyingPaused(new Date('2026-11-23T01:30:00Z'))).toBe(true); // Sunday 8:30pm (Ondo is open, Stokd still waits)
    expect(buyingPaused(new Date('2026-11-23T08:59:00Z'))).toBe(true); // Monday 3:59am
    expect(buyingPaused(new Date('2026-11-23T09:00:00Z'))).toBe(false); // Monday 4am
    expect(buyingResumesAt(new Date('2026-11-21T17:00:00Z'))?.toISOString()).toBe('2026-11-23T09:00:00.000Z');
  });

  it('keeps buying open on weekday nights', () => {
    expect(buyingPaused(new Date('2026-11-25T00:30:00Z'))).toBe(false); // Monday 7:30pm, Tuesday is a trading day
    expect(buyingPaused(new Date('2026-11-24T07:00:00Z'))).toBe(false); // Tuesday 2am
    expect(buyingResumesAt(new Date('2026-11-24T15:00:00Z'))).toBeNull();
  });

  it('pauses around NYSE holidays and early closes', () => {
    expect(buyingPaused(new Date('2026-11-26T00:00:00Z'))).toBe(true); // Wednesday 7pm before Thanksgiving
    expect(buyingPaused(new Date('2026-11-27T09:00:00Z'))).toBe(false); // Black Friday 4am
    expect(buyingPaused(new Date('2026-11-27T16:59:00Z'))).toBe(false); // Black Friday 11:59am
    expect(buyingPaused(new Date('2026-11-27T17:00:00Z'))).toBe(true); // noon, an hour before the 1pm close
    expect(buyingResumesAt(new Date('2026-11-27T17:00:00Z'))?.toISOString()).toBe('2026-11-30T09:00:00.000Z');
    // Summer time: New York is UTC-4, and the pause still starts at 7pm there.
    expect(buyingPaused(new Date('2026-07-02T22:59:00Z'))).toBe(false); // Thursday 6:59pm before July 3rd
    expect(buyingPaused(new Date('2026-07-02T23:00:00Z'))).toBe(true);
    expect(buyingResumesAt(new Date('2026-07-03T12:00:00Z'))?.toISOString()).toBe('2026-07-06T08:00:00.000Z');
  });

  it('refuses a buy with the time it opens again', () => {
    expect(() => assertBuyingOpen(new Date('2026-11-24T15:00:00Z'))).not.toThrow();
    expect(() => assertBuyingOpen(new Date('2026-11-21T17:00:00Z'))).toThrow(/Monday 4:00 AM New York time/);
  });

  it('names the session US shares are in, for the label by the price', () => {
    const at = (iso: string) => marketSession(new Date(iso));
    expect(at('2026-11-24T12:00:00Z')).toBe('pre'); // Tuesday 7am New York
    expect(at('2026-11-24T15:00:00Z')).toBe('regular'); // Tuesday 10am
    expect(at('2026-11-24T22:00:00Z')).toBe('after'); // Tuesday 5pm
    expect(at('2026-11-25T02:00:00Z')).toBe('overnight'); // Tuesday 9pm, Wednesday trades
    expect(at('2026-11-21T02:00:00Z')).toBe('weekend'); // Friday 9pm
    expect(at('2026-11-21T17:00:00Z')).toBe('weekend'); // Saturday
    expect(at('2026-11-23T08:00:00Z')).toBe('weekend'); // Monday 3am
    expect(at('2026-11-26T02:00:00Z')).toBe('holiday'); // Wednesday 9pm before Thanksgiving
    expect(at('2026-11-26T16:00:00Z')).toBe('holiday'); // Thanksgiving
    expect(at('2026-11-27T08:00:00Z')).toBe('holiday'); // Black Friday 3am
    // Black Friday closes at 1pm, after-hours ends at 5pm, then the weekend.
    expect(at('2026-11-27T17:00:00Z')).toBe('regular');
    expect(at('2026-11-27T18:30:00Z')).toBe('after');
    expect(at('2026-11-27T22:30:00Z')).toBe('weekend');
    // Summer time: 9:30am New York is 13:30 UTC.
    expect(at('2026-07-07T13:29:00Z')).toBe('pre');
    expect(at('2026-07-07T13:30:00Z')).toBe('regular');
  });

  it('says when the session ends and when regular hours open next', () => {
    expect(marketState(new Date('2026-11-24T15:00:00Z'))).toEqual({ session: 'regular', endsAt: '2026-11-24T21:00:00.000Z', opensAt: null });
    expect(marketState(new Date('2026-11-24T12:00:00Z'))).toEqual({ session: 'pre', endsAt: '2026-11-24T14:30:00.000Z', opensAt: '2026-11-24T14:30:00.000Z' });
    expect(marketState(new Date('2026-11-21T17:00:00Z'))).toEqual({ session: 'weekend', endsAt: '2026-11-23T09:00:00.000Z', opensAt: '2026-11-23T14:30:00.000Z' });
    expect(marketState(new Date('2026-11-26T16:00:00Z'))).toEqual({ session: 'holiday', endsAt: '2026-11-27T09:00:00.000Z', opensAt: '2026-11-27T14:30:00.000Z' });
  });
});
