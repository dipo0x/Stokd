import { parseAbi, type Address } from 'viem';

import { publicClient } from './client.js';

const feedAbi = parseAbi([
  'function decimals() view returns (uint8)',
  'function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)',
  'function getRoundData(uint80 roundId) view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)',
]);

export type Nav = {
  /** Latest NAV in dollars. Stops moving when the US market closes. */
  value: number;
  updatedAt: string;
  /** The NAV 24 hours before the latest update, or null if the feed has no round that old. */
  dayAgo: number | null;
};

const TTL_MS = 60_000;
const cache = new Map<string, { at: number; nav: Nav | null }>();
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
export async function readNav(feed: Address): Promise<Nav | null> {
  const hit = cache.get(feed);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.nav;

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
        updatedAt: new Date(Number(round[3]) * 1000).toISOString(),
        dayAgo,
      };
    }
  } catch {
    nav = null;
  }
  cache.set(feed, { at: Date.now(), nav });
  return nav;
}
