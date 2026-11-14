/** Stock base units to a readable amount: "0.05", "12.4", "1.2K". */
export function formatShares(units: string | null, decimals: number | null) {
  if (!units || decimals === null) return '0';
  const v = Number(BigInt(units)) / 10 ** decimals;
  if (v === 0) return '0';
  if (v >= 1_000) return `${(v / 1_000).toFixed(1)}K`;
  if (v >= 10) return v.toFixed(1);
  if (v >= 1) return v.toFixed(2);
  return v.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
}

/** Full dollars with cents: "$1,240.50". */
export function dollars(units: string | bigint | null) {
  const v = typeof units === 'bigint' ? units : BigInt(units ?? '0');
  const whole = (v / 1_000_000n).toLocaleString('en-US');
  const cents = String((v % 1_000_000n) / 10_000n).padStart(2, '0');
  return `$${whole}.${cents}`;
}

export const memberSince = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });

export type MarketStatus = { open: boolean; label: string; detail: string };

/**
 * Whether the US cash session (Mon-Fri 9:30-16:00 New York time) is open. Holidays aren't tracked,
 * so on one the app says "open" while the NAV feed is frozen; the feed's own timestamp is the truth.
 */
export function marketStatus(now = new Date()): MarketStatus {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    weekday: 'short',
    hour: 'numeric',
    minute: 'numeric',
    hour12: false,
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const day = get('weekday');
  const minutes = (Number(get('hour')) % 24) * 60 + Number(get('minute'));
  const open = 9 * 60 + 30;
  const close = 16 * 60;
  const weekday = !['Sat', 'Sun'].includes(day);

  const span = (m: number) => `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
  if (weekday && minutes >= open && minutes < close) {
    return { open: true, label: 'US market open', detail: `Closes in ${span(close - minutes)}` };
  }
  const nextDay = day === 'Fri' && minutes >= close ? 'Mon' : day === 'Sat' ? 'Mon' : day === 'Sun' ? 'Mon' : weekday && minutes >= close ? 'tomorrow' : 'today';
  return {
    open: false,
    label: 'US market closed',
    detail: `Opens ${nextDay} 9:30 ET. Prices show the last NAV`,
  };
}
