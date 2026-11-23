/**
 * When Ondo Stocks trade (docs.ondo.finance/ondo-stocks/market-hours-and-trading-availability): 24/5, from
 * 8:05pm New York time Sunday to 7:59pm Friday, with short pauses around each session change, closed on NYSE
 * holidays and after 1pm on early-close days. Pure, so it's tested. This is only the timetable: Jupiter has the
 * last word (index.ts asks it), because Ondo can also pause a single token or the whole platform.
 */

export type Session = 'overnight' | 'pre' | 'core' | 'post' | 'closed';

/** NYSE full holidays (nyse.com/markets/hours-calendars), New York dates. */
const HOLIDAYS = new Set([
  '2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25',
  '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24',
]);
/** NYSE 1pm early closes. */
export const EARLY_CLOSE = new Set(['2026-11-27', '2026-12-24', '2027-11-26']);

const NY = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  weekday: 'short',
});

/** New York date (YYYY-MM-DD) and minutes past midnight at `at`. */
export function nyParts(at: Date) {
  const p = Object.fromEntries(NY.formatToParts(at).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

export const addDays = (date: string, days: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay(); // 0 Sunday

/** A weekday that isn't an NYSE holiday. */
export const tradingDay = (date: string) => {
  const w = weekday(date);
  return w !== 0 && w !== 6 && !HOLIDAYS.has(date);
};

const m = (h: number, min = 0) => h * 60 + min;

/** The Ondo session at `at` by the timetable. */
export function ondoSession(at: Date): Session {
  const { date, minutes } = nyParts(at);
  // 8:05pm onwards is the overnight session of the next trading day.
  if (minutes >= m(20, 5)) return tradingDay(addDays(date, 1)) ? 'overnight' : 'closed';
  if (!tradingDay(date)) return 'closed';
  if (minutes < m(3, 55)) return 'overnight';
  if (minutes < m(4, 1)) return 'closed';
  if (minutes < m(9, 29)) return 'pre';
  if (minutes < m(9, 31)) return 'closed';
  if (EARLY_CLOSE.has(date)) return minutes < m(13) ? 'core' : 'closed';
  if (minutes < m(15, 59)) return 'core';
  if (minutes < m(16, 1)) return 'closed';
  if (minutes < m(19, 59)) return 'post';
  return 'closed';
}

/** The next time the timetable opens after `at` (to the minute), or null within a session. */
export function nextOpen(at: Date): Date | null {
  if (ondoSession(at) !== 'closed') return null;
  // Walk forward a minute at a time from the next whole minute; never more than a long weekend away.
  const start = Math.ceil(at.getTime() / 60_000) * 60_000;
  for (let t = start; t < start + 6 * 86_400_000; t += 60_000) {
    if (ondoSession(new Date(t)) !== 'closed') return new Date(t);
  }
  return null;
}
