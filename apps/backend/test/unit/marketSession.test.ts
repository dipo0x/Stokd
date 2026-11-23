import { describe, expect, it } from 'vitest';

import { judgeRoute, ROUTE_TOLERANCE } from '../../src/market/routeCheck.js';
import { CLOSED_TOLERANCE_PCT, OPEN_TOLERANCE_PCT, sharesTrading, tolerancePct } from '../../src/market/session.js';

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
});
