import { intlTag, t } from '@/lib/i18n';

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
  new Date(iso).toLocaleDateString(intlTag(), { month: 'short', year: 'numeric' });

/** `short` is the one-line version for tight spots: "Closes in 2h 05m", "Opens 2:30 PM WAT". */
export type MarketStatus = { open: boolean; label: string; detail: string; short: string };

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

  const span = (m: number) => t('home.market.span', { h: Math.floor(m / 60), m: String(m % 60).padStart(2, '0') });
  if (weekday && minutes >= open && minutes < close) {
    const closes = t('home.market.closesIn', { time: span(close - minutes) });
    return { open: true, label: t('home.market.open'), detail: closes, short: closes };
  }
  const next = nextOpenLabel(now);
  return {
    open: false,
    label: t('home.market.closed'),
    detail: t('home.market.opensDetail', { when: next.full }),
    short: t('home.market.opens', { when: next.short }),
  };
}

const NY = 'America/New_York';
const nyParts = (d: Date) => {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: NY, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hour12: false, weekday: 'short' }).formatToParts(d);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? '';
  return { y: Number(g('year')), m: Number(g('month')), d: Number(g('day')), h: Number(g('hour')) % 24, min: Number(g('minute')), wd: g('weekday') };
};

/** The moment New York's clock next reads 9:30 on a weekday. */
function nextOpenInstant(now: Date): Date {
  for (let k = 0; k < 8; k++) {
    const probe = new Date(now.getTime() + k * 86_400_000);
    const { y, m, d, wd } = nyParts(probe);
    if (wd === 'Sat' || wd === 'Sun') continue;
    // 9:30 New York is 13:30 or 14:30 UTC depending on daylight saving; take the one that reads 9:30.
    for (const utcHour of [13, 14]) {
      const t = new Date(Date.UTC(y, m - 1, d, utcHour, 30));
      const n = nyParts(t);
      if (n.h === 9 && n.min === 30 && t.getTime() > now.getTime()) return t;
    }
  }
  return now;
}

/** "tomorrow 2:30 PM WAT": the next open in the person's own time zone, not New York's. `short` drops "today". */
function nextOpenLabel(now: Date): { full: string; short: string } {
  const at = nextOpenInstant(now);
  const dayKey = (d: Date) => d.toLocaleDateString('en-CA');
  const tomorrow = new Date(now.getTime() + 86_400_000);
  const isToday = dayKey(at) === dayKey(now);
  const time = at.toLocaleTimeString(intlTag(), { hour: 'numeric', minute: '2-digit' });
  const nameOf = (style: 'short' | 'long') =>
    new Intl.DateTimeFormat('en-US', { timeZoneName: style }).formatToParts(at).find((x) => x.type === 'timeZoneName')?.value ?? '';
  let zone = nameOf('short');
  // Hermes prints Africa's zones as "GMT+1"; spell them the way people there do.
  const long = nameOf('long');
  if (/West Africa/i.test(long)) zone = 'WAT';
  else if (/Central Africa/i.test(long)) zone = 'CAT';
  else if (/East Africa/i.test(long)) zone = 'EAT';
  else if (/South Africa/i.test(long)) zone = 'SAST';
  else if (zone === 'GMT+1' && /^Africa\//.test(Intl.DateTimeFormat().resolvedOptions().timeZone ?? '')) zone = 'WAT';
  const clock = `${time} ${zone}`.trim();
  const full = isToday
    ? t('home.market.when.today', { time: clock })
    : dayKey(at) === dayKey(tomorrow)
      ? t('home.market.when.tomorrow', { time: clock })
      : t('home.market.when.day', { day: at.toLocaleDateString(intlTag(), { weekday: 'long' }), time: clock });
  return { full, short: isToday ? clock : full };
}
