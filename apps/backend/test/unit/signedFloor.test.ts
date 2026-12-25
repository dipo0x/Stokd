/**
 * The floor the quote key signs for squad fills and allowance buys (market/signedFloor.ts): never below fair
 * value less tolerance and slippage, never signed for a quote already worse than that, and never signed at all
 * without Stokd's own price.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/db/client.js', () => ({ db: {}, schema: {} }));
const reference = vi.hoisted(() => ({ value: null as number | null | 'hang' | 'throw' }));
vi.mock('../../src/market/routable.js', () => ({
  independentReference: async () => {
    if (reference.value === 'throw') throw new Error('feed down');
    if (reference.value === 'hang') return new Promise(() => {});
    return reference.value;
  },
}));
vi.mock('../../src/market/session.js', () => ({ tolerancePct: () => 3 }));

const { floorFor, signedFloor, SIGNED_MAX_SLIPPAGE_BPS } = await import('../../src/market/signedFloor.js');

// $100 of USDC for a token worth $50 (18 dp): 2 tokens at fair value.
const stock = { address: '0x' + '0a'.repeat(20), symbol: 'NVDAon', decimals: 18, priceFeed: null, multiplier: 1 };
const TWO = 2n * 10n ** 18n;
const quote = (amountOut: bigint, minOut: bigint) => ({ amountIn: '100000000', amountOut: amountOut.toString(), minOut: minOut.toString() });

describe('floorFor', () => {
  it('keeps the router floor when it is already tighter than the reference allows', () => {
    const q = quote((TWO * 99n) / 100n, (TWO * 98n) / 100n);
    expect(floorFor(q, 18, 50, 0.04)).toBe((TWO * 98n) / 100n);
  });

  it('raises a router floor that is far below fair value up to fair value less the allowance', () => {
    // The route quotes ~fair but would accept almost nothing.
    const q = quote(TWO, 1n);
    expect(floorFor(q, 18, 50, 0.04)).toBe((TWO * 96n) / 100n);
  });

  it('refuses a quote whose own output is already worse than that', () => {
    const q = quote((TWO * 90n) / 100n, (TWO * 89n) / 100n);
    expect(() => floorFor(q, 18, 50, 0.04)).toThrow(expect.objectContaining({ status: 422, code: 'price_off' }));
  });

  it('works for a 6-decimal token and a price with cents', () => {
    // $100 at $123.45 a token = 0.810044 tokens.
    const q = { amountIn: '100000000', amountOut: '810044', minOut: '1' };
    expect(floorFor(q, 6, 123.45, 0.04)).toBe((810044n * 9600n) / 10000n);
  });

  it('refuses a reference that is not a price', () => {
    for (const r of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => floorFor(quote(TWO, TWO), 18, r, 0.04)).toThrow(expect.objectContaining({ status: 503 }));
    }
  });
});

describe('signedFloor', () => {
  beforeEach(() => {
    reference.value = 50;
  });

  it('uses tolerance plus slippage below the reference', async () => {
    // 3% tolerance + 1% slippage.
    expect(await signedFloor(stock, quote(TWO, 1n), 100)).toBe((TWO * 96n) / 100n);
  });

  it('signs nothing without a reference, or when the price source fails', async () => {
    for (const v of [null, 'throw'] as const) {
      reference.value = v;
      await expect(signedFloor(stock, quote(TWO, TWO), 100)).rejects.toMatchObject({ status: 503, code: 'no_reference' });
    }
  });

  it('signs nothing when the price source hangs', async () => {
    vi.useFakeTimers();
    try {
      reference.value = 'hang';
      const p = signedFloor(stock, quote(TWO, TWO), 100);
      const check = expect(p).rejects.toMatchObject({ code: 'no_reference' });
      await vi.advanceTimersByTimeAsync(9_000);
      await check;
    } finally {
      vi.useRealTimers();
    }
  });

  it('refuses slippage above the signed cap', async () => {
    await expect(signedFloor(stock, quote(TWO, TWO), SIGNED_MAX_SLIPPAGE_BPS + 1)).rejects.toMatchObject({ status: 400 });
  });
});
