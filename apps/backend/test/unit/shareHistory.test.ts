import { describe, expect, it } from 'vitest';

import { parseHistory } from '../../src/market/shareHistory.js';

describe('parseHistory', () => {
  it('keeps weekly closes in order and drops gaps and bad values', () => {
    const body = { chart: { result: [{ timestamp: [100, 200, 300, 400, 500], indicators: { quote: [{ close: [1.5, null, 0, Number.NaN, 2.25] }] } }] } };
    expect(parseHistory(body)).toEqual([
      { t: 100, v: 1.5 },
      { t: 500, v: 2.25 },
    ]);
  });

  it('answers empty for a reply with no data', () => {
    expect(parseHistory({})).toEqual([]);
    expect(parseHistory({ chart: { result: null } })).toEqual([]);
  });
});
