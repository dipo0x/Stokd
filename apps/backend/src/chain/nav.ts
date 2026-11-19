import { parseAbi, type Address } from 'viem';

import { shared } from '../cache.js';

import { marketClient as publicClient } from './market.js';

const feedAbi = parseAbi([
  'function decimals() view returns (uint8)',
  'function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)',
  'function getRoundData(uint80 roundId) view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)',
]);

export type Nav = {
  /** Latest NAV in dollars, for display. Stops moving when the US market closes. */
  value: number;
  /** The same NAV exactly as the feed reports it (integer string, `decimals` places), for money math in bigint. */
  answer?: string;
  decimals?: number;
  updatedAt: string;
  /** The NAV 24 hours before the latest update, or null if the feed has no round that old. */
  dayAgo: number | null;
};

/**
 * Backpressure on the RPC: a cold cache (a deploy, a Redis flush) would otherwise start a NAV read and a
 * history search for every stock at once. At most this many loads run together; the rest queue.
 */
const MAX_LOADS = 12;
let loading = 0;
const queue: (() => void)[] = [];
async function limited<T>(fn: () => Promise<T>): Promise<T> {
  if (loading >= MAX_LOADS) await new Promise<void>((r) => queue.push(r));
  loading++;
  try {
    return await fn();
  } finally {
    loading--;
    queue.shift()?.();
  }
}

const PHASE_SHIFT = 64n;
const ROUND_MASK = (1n << PHASE_SHIFT) - 1n;

/**
 * Chainlink round ids pack a phase and a per-phase round number, and rounds are time-ordered inside
 * a phase, so the round from a day ago is found by binary search instead of walking back one by one.
 */
async function priceAt(feed: Address, latestRoundId: bigint, target: bigint, decimals: number) {
  const phase = latestRoundId >> PHASE_SHIFT;
  let lo = 1n;
  let hi = latestRoundId & ROUND_MASK;
  const read = async (n: bigint) => {
    try {
      return await publicClient.readContract({
        address: feed,
        abi: feedAbi,
        functionName: 'getRoundData',
        args: [(phase << PHASE_SHIFT) | n],
      });
    } catch {
      return null;
    }
  };
  while (lo < hi) {
    const mid = (lo + hi + 1n) / 2n;
    const round = await read(mid);
    if (round && round[3] <= target) lo = mid;
    else hi = mid - 1n;
  }
  const round = await read(lo);
  if (!round || round[3] > target || round[1] <= 0n) return null;
  return Number(round[1]) / 10 ** decimals;
}

/** Latest NAV and the one from a day earlier for a stock's Chainlink feed. Cached for a minute. */
export function readNav(feed: Address): Promise<Nav | null> {
  // A failed read comes back null; that is never kept, so one RPC hiccup cannot leave a stock without a price.
  return shared(`nav:${feed}`, (v: Nav | null) => (v ? 60 : 0), () => limited(async () => {
    let nav: Nav | null = null;
    try {
      const [decimals, round] = await Promise.all([
        publicClient.readContract({ address: feed, abi: feedAbi, functionName: 'decimals' }),
        publicClient.readContract({ address: feed, abi: feedAbi, functionName: 'latestRoundData' }),
      ]);
      if (round[1] > 0n) {
        const dayAgo = await priceAt(feed, round[0], round[3] - 86_400n, decimals).catch(() => null);
        nav = {
          value: Number(round[1]) / 10 ** decimals,
          answer: round[1].toString(),
          decimals,
          updatedAt: new Date(Number(round[3]) * 1000).toISOString(),
          dayAgo,
        };
      }
    } catch {
      nav = null;
    }
    return nav;
  }));
}

export type Point = { t: number; v: number };


/**
 * NAV readings over a window, oldest first, each with its onchain timestamp (unix seconds).
 * `seconds` null means everything the current feed phase holds. Finds the first round inside the
 * window with batched probes (one multicall per step), then reads up to `points` evenly spaced
 * rounds after it in one more multicall. Windows with few rounds come back complete.
 */
export function readHistory(feed: Address, seconds: number | null, points = 60): Promise<Point[] | null> {
  // As above: only a real chart is kept, never a failed or empty read.
  return shared(`history:${feed}:${seconds}:${points}`, (v: Point[] | null) => (v ? 5 * 60 : 0), () => limited(async () => {
    let out: Point[] | null = null;
    try {
      const [decimals, latest] = await Promise.all([
        publicClient.readContract({ address: feed, abi: feedAbi, functionName: 'decimals' }),
        publicClient.readContract({ address: feed, abi: feedAbi, functionName: 'latestRoundData' }),
      ]);
      const phase = latest[0] >> PHASE_SHIFT;
      const newest = latest[0] & ROUND_MASK;
      const since = seconds === null ? 0n : latest[3] - BigInt(seconds);
      const call = (n: bigint) => ({
        address: feed,
        abi: feedAbi,
        functionName: 'getRoundData' as const,
        args: [(phase << PHASE_SHIFT) | n] as const,
      });

      let lo = 1n;
      let hi = newest;
      if (since > 0n) {
        while (hi - lo > 16n) {
          const probes = Array.from({ length: 17 }, (_, i) => lo + ((hi - lo) * BigInt(i)) / 16n);
          const res = await publicClient.multicall({ allowFailure: true, contracts: probes.map(call) });
          // The first probe already inside the window: the start lies between it and the probe before.
          const idx = res.findIndex((r) => r.status === 'success' && r.result[3] >= since);
          if (idx <= 0) {
            if (idx < 0) lo = probes[16]!;
            break;
          }
          lo = probes[idx - 1]!;
          hi = probes[idx]!;
        }
        const tail = Array.from({ length: Number(hi - lo) + 1 }, (_, i) => lo + BigInt(i));
        const res = await publicClient.multicall({ allowFailure: true, contracts: tail.map(call) });
        const k = res.findIndex((r) => r.status === 'success' && r.result[3] >= since);
        if (k >= 0) lo = tail[k]!;
      }

      const span = newest - lo;
      if (span >= 1n) {
        const count = BigInt(Math.min(points, Number(span) + 1));
        const ids = Array.from({ length: Number(count) }, (_, i) => lo + (span * BigInt(i)) / (count - 1n));
        const res = await publicClient.multicall({ allowFailure: true, contracts: [...new Set(ids)].map(call) });
        const pts = res.flatMap((r) =>
          r.status === 'success' && r.result[1] > 0n ? [{ t: Number(r.result[3]), v: Number(r.result[1]) / 10 ** decimals }] : [],
        );
        if (pts.length >= 2) out = pts.sort((a, b) => a.t - b.t);
      }
    } catch {
      out = null;
    }
    return out;
  }));
}

/** Values only, for the list sparklines: about `points` readings over the last `days` days. */
export async function readSeries(feed: Address, days = 7, points = 28): Promise<number[] | null> {
  const pts = await readHistory(feed, days * 86_400, points);
  return pts && pts.length >= 3 ? pts.map((p) => p.v) : null;
}
