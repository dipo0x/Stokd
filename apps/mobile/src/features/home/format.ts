import type { OpenSquad } from '@/lib/api';
import { t } from '@/lib/i18n';
import { testSymbolFor } from '@/lib/stockNames';

const USDC = 1_000_000n;

/** USDC base units (6 decimals) split into whole dollars and cents, for the big balance. */
export function splitDollars(units: string | null) {
  const v = units ? BigInt(units) : 0n;
  const whole = (v / USDC).toLocaleString('en-US');
  const cents = String((v % USDC) / 10_000n).padStart(2, '0');
  return { whole, cents };
}

/** "$10", "$48.2K": whole dollars, compacted past a thousand. */
export function compactDollars(units: bigint) {
  const dollars = Number(units / 10_000n) / 100;
  if (dollars >= 1_000_000) return `$${(dollars / 1_000_000).toFixed(1)}M`;
  if (dollars >= 1_000) return `$${(dollars / 1_000).toFixed(1)}K`;
  return `$${Number.isInteger(dollars) ? dollars : dollars.toFixed(2)}`;
}

export function timeLeft(deadline: string, now = Date.now()) {
  const ms = new Date(deadline).getTime() - now;
  if (ms <= 0) return t('home.time.ended');
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return t('home.time.minutesLeft', { n: Math.max(1, minutes) });
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return t('home.time.hoursLeft', { n: hours });
  return t('home.time.daysLeft', { n: Math.floor(hours / 24) });
}

export const shortAddress = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`;

/** The ticker without the tokenized "c" suffix, or a placeholder while the stock is unindexed. */
export const tickerOf = (squad: OpenSquad) => (squad.stock.symbol ?? testSymbolFor(squad.stock.address))?.replace(/c$/, '') ?? t('home.stockFallback');

export type HotStock = {
  address: string;
  symbol: string;
  openCount: number;
  /** USDC base units already committed across its open squads. */
  stacked: bigint;
  /** The open squad closest to full, shown as seat dots. */
  closest: OpenSquad;
};

/** Open squads grouped by stock, biggest pile of committed money first. */
export function hotStocks(squads: OpenSquad[], limit = 5): HotStock[] {
  const byStock = new Map<string, HotStock>();
  for (const s of squads) {
    const committed = BigInt(s.seatPrice) * BigInt(s.seatsTaken);
    const hot = byStock.get(s.stock.address);
    if (!hot) {
      byStock.set(s.stock.address, {
        address: s.stock.address,
        symbol: s.stock.symbol ?? t('home.stockFallback'),
        openCount: 1,
        stacked: committed,
        closest: s,
      });
      continue;
    }
    hot.openCount += 1;
    hot.stacked += committed;
    if (s.seatsTaken / s.seats > hot.closest.seatsTaken / hot.closest.seats) hot.closest = s;
  }
  return [...byStock.values()]
    .sort((a, b) => (b.stacked === a.stacked ? b.openCount - a.openCount : b.stacked > a.stacked ? 1 : -1))
    .slice(0, limit);
}
