import { describe, expect, it } from 'vitest';

import { formatUsdc, MAX_UINT256, parseUsdc } from '../../src/money.js';
import { forAll } from './prop.js';

/** The formatter templates.ts and activity.ts used before: through a float. */
const floatUsd = (units: bigint) =>
  (Number(units) / 1e6).toLocaleString('en-US', { style: 'currency', currency: 'USD' });

const plain = (s: string) => s.replace(/[$,]/g, '');

describe('formatUsdc', () => {
  it('formats whole cents with grouping', () => {
    expect(formatUsdc(0n)).toBe('$0.00');
    expect(formatUsdc(1_000_000n)).toBe('$1.00');
    expect(formatUsdc(1_234_567_890_000n)).toBe('$1,234,567.89');
    expect(formatUsdc('25000000')).toBe('$25.00');
    expect(formatUsdc(-1_500_000n)).toBe('-$1.50');
    expect(formatUsdc(1_500_000n, { symbol: false })).toBe('1.50');
  });

  it('rounds half a cent up, on the exact value', () => {
    expect(formatUsdc(4_999n)).toBe('$0.00');
    expect(formatUsdc(5_000n)).toBe('$0.01');
    expect(formatUsdc(1_005_000n)).toBe('$1.01');
    expect(formatUsdc(-5_000n)).toBe('-$0.01');
  });

  it('keeps the right cent past 2^55 base units, where the old float formatter drifted', () => {
    // Found by searching random amounts: the float path is off by a cent or more from about $36 billion up.
    expect(formatUsdc(67_934_325_356_154_997n)).toBe('$67,934,325,356.15');
    expect(floatUsd(67_934_325_356_154_997n)).toBe('$67,934,325,356.16');
    expect(formatUsdc(412_728_672_727_575_618_194n)).toBe('$412,728,672,727,575.62');
    expect(floatUsd(412_728_672_727_575_618_194n)).toBe('$412,728,672,727,575.60');
  });

  it('keeps all six decimals when asked', () => {
    expect(formatUsdc(1n, { decimals: 6 })).toBe('$0.000001');
    expect(formatUsdc(123_456_789n, { decimals: 6, symbol: false })).toBe('123.456789');
  });

  it('property: 6-decimal text parses back to the same amount, up to uint256', () => {
    forAll(2000, (r) => {
      const u = r.amount(256);
      expect(parseUsdc(plain(formatUsdc(u, { decimals: 6 })))).toBe(u);
    });
  });

  it('property: 2-decimal text is the nearest whole cent, half up', () => {
    forAll(2000, (r) => {
      const u = r.amount(200);
      const cents = parseUsdc(plain(formatUsdc(u)))!;
      expect(cents % 10_000n).toBe(0n);
      const diff = cents - u;
      expect(diff >= -4_999n && diff <= 5_000n).toBe(true);
      if (u % 10_000n === 5_000n) expect(diff).toBe(5_000n);
    });
  });

  it('property: same text as the old float formatter below 2^50 base units (~$1.1 billion), half cents included', () => {
    forAll(3000, (r) => {
      let u = r.bits(r.int(1, 50));
      if (r.next() < 0.5) u = u - (u % 10_000n) + 5_000n; // force a half cent
      expect(formatUsdc(u)).toBe(floatUsd(u));
    });
  });

  it('property: grouping never changes the digits', () => {
    forAll(500, (r) => {
      const u = r.amount(256);
      const s = formatUsdc(u, { decimals: 6, symbol: false });
      expect(s).toMatch(/^\d{1,3}(,\d{3})*\.\d{6}$/);
    });
  });
});

describe('parseUsdc', () => {
  it('reads plain decimals into base units', () => {
    expect(parseUsdc('0')).toBe(0n);
    expect(parseUsdc('1')).toBe(1_000_000n);
    expect(parseUsdc('1.5')).toBe(1_500_000n);
    expect(parseUsdc('0.000001')).toBe(1n);
    expect(parseUsdc('00012.340000')).toBe(12_340_000n);
  });

  it('refuses anything that is not a plain, unsigned, at-most-6-decimal number', () => {
    for (const bad of ['', '.', '1.', '.5', '-1', '+1', '1e6', '1,000', ' 1', '1 ', '0x10', '1.0000001', 'NaN', 'Infinity', '١']) {
      expect(parseUsdc(bad), bad).toBeNull();
    }
  });

  it('enforces the ceiling', () => {
    expect(parseUsdc('100', 100_000_000n)).toBe(100_000_000n);
    expect(parseUsdc('100.000001', 100_000_000n)).toBeNull();
    const top = MAX_UINT256 / 1_000_000n;
    expect(parseUsdc(top.toString())).toBe(top * 1_000_000n);
    expect(parseUsdc((top + 1n).toString())).toBeNull();
  });

  it('property: equals integer arithmetic on the digits, never a float', () => {
    forAll(2000, (r) => {
      const whole = r.bits(r.int(1, 200));
      const fracDigits = r.int(0, 6);
      const frac = fracDigits ? r.bits(20) % 10n ** BigInt(fracDigits) : 0n;
      const text = fracDigits ? `${whole}.${frac.toString().padStart(fracDigits, '0')}` : `${whole}`;
      const want = whole * 1_000_000n + frac * 10n ** BigInt(6 - fracDigits);
      expect(parseUsdc(text)).toBe(want <= MAX_UINT256 ? want : null);
    });
  });

  it('property: a 7th decimal is always refused', () => {
    forAll(300, (r) => {
      expect(parseUsdc(`${r.bits(30)}.${r.bits(20).toString().padStart(7, '0').slice(-7)}`)).toBeNull();
    });
  });
});
