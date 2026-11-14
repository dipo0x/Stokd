/** Amounts as base-unit bigints and back. Money never goes through floating point on the way in. */

export const USDC_DECIMALS = 6;

/** "12.5" -> 12_500_000n for 6 decimals. Empty or "." is 0. */
export function toUnits(text: string, decimals: number): bigint {
  const [whole = '', frac = ''] = text.split('.');
  const padded = (frac + '0'.repeat(decimals)).slice(0, decimals);
  return BigInt(whole || '0') * 10n ** BigInt(decimals) + BigInt(padded || '0');
}

export const fromUnits = (units: bigint | string, decimals: number) => Number(BigInt(units)) / 10 ** decimals;

/** Token amounts: 0.0652, 1.25, 12.4. Enough digits to mean something for small buys. */
export function tokenAmount(v: number) {
  if (v === 0) return '0';
  if (v >= 100) return v.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (v >= 1) return v.toLocaleString('en-US', { maximumFractionDigits: 4 });
  return v.toLocaleString('en-US', { maximumSignificantDigits: 3, maximumFractionDigits: 6 });
}

const VENUES: Record<string, string> = { aero: 'Aerodrome', aerodrome: 'Aerodrome', aerocl: 'Aerodrome', uniswap: 'Uniswap', uni: 'Uniswap' };

/** "aerocl" -> "Aerodrome". Unknown router names are shown as given, capitalised. */
export function venueName(raw: string) {
  const key = raw.toLowerCase().replace(/[^a-z]/g, '');
  const hit = Object.entries(VENUES).find(([k]) => key.startsWith(k));
  return hit ? hit[1] : raw.charAt(0).toUpperCase() + raw.slice(1);
}
