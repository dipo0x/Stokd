/**
 * USDC amounts as exact integers. USDC has 6 decimals, so "$1.50" is 1_500_000 base units. Everything here
 * is bigint arithmetic: going through a JS number loses whole cents above about $9 billion and rounds
 * half-cents the wrong way (1.005 is 1.00499999… as a float).
 */

export const USDC_DECIMALS = 6;
const SCALE = 10n ** BigInt(USDC_DECIMALS);
/** The largest amount a uint256 can hold, the ceiling for anything that came from the chain. */
export const MAX_UINT256 = (1n << 256n) - 1n;

/**
 * "1234.5" or "1234.500000" to base units. Plain decimal only: no sign, no exponent, no grouping, at most
 * 6 decimals, at most `max` in total. Null when the text isn't that.
 */
export function parseUsdc(text: string, max: bigint = MAX_UINT256): bigint | null {
  const m = /^(\d{1,78})(?:\.(\d{1,6}))?$/.exec(text);
  if (!m) return null;
  const units = BigInt(m[1]!) * SCALE + BigInt((m[2] ?? '').padEnd(USDC_DECIMALS, '0'));
  return units <= max ? units : null;
}

/** Thousands separators, the en-US way. */
const group = (digits: string) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/**
 * Base units to "$1,234.56": rounded half away from zero to whole cents (the same rule as
 * Intl.NumberFormat, applied to the exact value instead of a float). `decimals: 6` keeps every digit,
 * so the text parses back to the same amount.
 */
export function formatUsdc(units: bigint | string, opts: { decimals?: 2 | 6; symbol?: boolean } = {}): string {
  let v = typeof units === 'bigint' ? units : BigInt(units);
  const negative = v < 0n;
  if (negative) v = -v;
  const decimals = opts.decimals ?? 2;
  if (decimals === 2) {
    const step = SCALE / 100n;
    v = ((v + step / 2n) / step) * step;
  }
  const whole = v / SCALE;
  const frac = (v % SCALE).toString().padStart(USDC_DECIMALS, '0').slice(0, decimals);
  return `${negative ? '-' : ''}${opts.symbol === false ? '' : '$'}${group(whole.toString())}.${frac}`;
}
