import type { OpenSquad } from '@/lib/api';

import { compactDollars, hotStocks, splitDollars, timeLeft } from '../format';
import { dollars, formatShares, marketStatus } from '../numbers';

// format.ts reads stock names, which would otherwise reach for the API.
jest.mock('@/lib/stockNames', () => ({ testSymbolFor: () => null }));

const NOW = Date.UTC(2026, 10, 18, 12, 0, 0);
const at = (ms: number) => new Date(NOW + ms).toISOString();
const MIN = 60_000;
const HOUR = 60 * MIN;

describe('timeLeft', () => {
  it('says ended once the deadline has passed', () => {
    expect(timeLeft(at(0), NOW)).toBe('ended');
    expect(timeLeft(at(-5 * MIN), NOW)).toBe('ended');
  });

  it('never says 0 minutes while time remains', () => {
    expect(timeLeft(at(30_000), NOW)).toBe('1m left');
  });

  it('counts minutes, then hours up to two days, then days', () => {
    expect(timeLeft(at(59 * MIN), NOW)).toBe('59m left');
    expect(timeLeft(at(60 * MIN), NOW)).toBe('1h left');
    expect(timeLeft(at(47 * HOUR + 59 * MIN), NOW)).toBe('47h left');
    expect(timeLeft(at(48 * HOUR), NOW)).toBe('2d left');
    expect(timeLeft(at(10 * 24 * HOUR + 5 * HOUR), NOW)).toBe('10d left');
  });
});

describe('money formatting', () => {
  it('splits USDC base units into dollars and cents without rounding up', () => {
    expect(splitDollars('1234567890')).toEqual({ whole: '1,234', cents: '56' });
    expect(splitDollars('999999')).toEqual({ whole: '0', cents: '99' });
    expect(splitDollars(null)).toEqual({ whole: '0', cents: '00' });
  });

  it('compacts large amounts', () => {
    expect(compactDollars(10_000_000n)).toBe('$10');
    expect(compactDollars(10_500_000n)).toBe('$10.50');
    expect(compactDollars(48_200_000_000n)).toBe('$48.2K');
    expect(compactDollars(2_500_000_000_000n)).toBe('$2.5M');
  });

  it('prints full dollars with cents from base units or bigint', () => {
    expect(dollars('1240500000')).toBe('$1,240.50');
    expect(dollars(5n)).toBe('$0.00');
    expect(dollars(null)).toBe('$0.00');
  });

  it('formats share amounts by size', () => {
    expect(formatShares(null, 18)).toBe('0');
    expect(formatShares('5', null)).toBe('0');
    expect(formatShares('0', 18)).toBe('0');
    expect(formatShares('50000000000000000', 18)).toBe('0.05');
    expect(formatShares('1500000000000000000', 18)).toBe('1.50');
    expect(formatShares('12400000000000000000', 18)).toBe('12.4');
    expect(formatShares('1200000000000000000000', 18)).toBe('1.2K');
  });
});

describe('marketStatus', () => {
  it('is open on a weekday morning in New York, with time to the close', () => {
    // Wednesday 10:00 in New York (EST).
    const s = marketStatus(new Date(Date.UTC(2026, 10, 18, 15, 0)));
    expect(s.open).toBe(true);
    expect(s.label).toBe('US market open');
    expect(s.short).toBe('Closes in 6h 00m');
  });

  it('is closed before the bell and at the weekend', () => {
    expect(marketStatus(new Date(Date.UTC(2026, 10, 18, 14, 0))).open).toBe(false); // 9:00
    expect(marketStatus(new Date(Date.UTC(2026, 10, 18, 21, 0))).open).toBe(false); // 16:00
    const saturday = marketStatus(new Date(Date.UTC(2026, 10, 21, 16, 0)));
    expect(saturday.open).toBe(false);
    expect(saturday.label).toBe('US market closed');
    expect(saturday.short).toMatch(/^Opens /);
  });
});

describe('hotStocks', () => {
  const squad = (id: string, stock: string, seatPrice: string, seats: number, seatsTaken: number): OpenSquad => ({
    id,
    code: id,
    creator: '0x0',
    stock: { address: stock, symbol: stock.toUpperCase(), name: null, decimals: 18 },
    seats,
    seatsTaken,
    seatsLeft: seats - seatsTaken,
    seatPrice,
    deadline: at(HOUR),
  });

  it('groups by stock, most money committed first, and keeps the squad closest to full', () => {
    const list = hotStocks([
      squad('1', 'aapl', '10000000', 5, 1),
      squad('2', 'tsla', '50000000', 4, 2),
      squad('3', 'aapl', '10000000', 4, 3),
    ]);
    expect(list.map((h) => h.address)).toEqual(['tsla', 'aapl']);
    expect(list[1]!.openCount).toBe(2);
    expect(list[1]!.stacked).toBe(40_000_000n);
    expect(list[1]!.closest.id).toBe('3');
  });
});
