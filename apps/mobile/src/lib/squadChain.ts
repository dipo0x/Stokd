import { createPublicClient, encodeFunctionData, erc20Abi, http, parseAbi, type Chain } from 'viem';
import { base, baseSepolia } from 'viem/chains';

import type { AppConfig } from './api';

const RPC: Record<number, string> = { 8453: 'https://mainnet.base.org', 84532: 'https://sepolia.base.org' };
const CHAINS: Record<number, Chain> = { [base.id]: base, [baseSepolia.id]: baseSepolia };

const squadAbi = parseAbi([
  'function takeSeat(uint256 squadId)',
  'function coverSeat(uint256 squadId, address member)',
  'function fill(uint256 squadId, bytes swapData, uint256 minStockOut, uint256 poolId, bytes boostSwapData, uint256 boostMinOut)',
  'function refund(uint256 squadId)',
]);
const routerAbi = parseAbi(['function swap(address tokenIn, uint256 amountIn, address tokenOut, uint256 amountOut, address to)']);

export type Call = { to: string; data: string; value?: string };

/** A read-only client for the chain the squads run on. */
export function squadClient(cfg: AppConfig) {
  return createPublicClient({ chain: CHAINS[cfg.squadChainId], transport: http(RPC[cfg.squadChainId]) });
}

/** USDC the wallet holds on the squads' chain, in 6-decimal base units. */
export async function squadUsdcBalance(cfg: AppConfig, owner: string): Promise<bigint> {
  if (!cfg.usdc) return 0n;
  return squadClient(cfg).readContract({ address: cfg.usdc as `0x${string}`, abi: erc20Abi, functionName: 'balanceOf', args: [owner as `0x${string}`] });
}

/** Approve exactly what the seats cost (only if the allowance is short), then take them. */
export async function joinCalls(cfg: AppConfig, owner: string, squadId: string, seatPrice: bigint, friend?: string): Promise<Call[]> {
  if (!cfg.squad || !cfg.usdc) throw new Error('Squads aren’t set up on the server yet.');
  const need = seatPrice * (friend ? 2n : 1n);
  const allowance = await squadClient(cfg).readContract({
    address: cfg.usdc as `0x${string}`,
    abi: erc20Abi,
    functionName: 'allowance',
    args: [owner as `0x${string}`, cfg.squad as `0x${string}`],
  });
  const calls: Call[] = [];
  if (allowance < need) {
    calls.push({ to: cfg.usdc, data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [cfg.squad as `0x${string}`, need] }) });
  }
  calls.push({ to: cfg.squad, data: encodeFunctionData({ abi: squadAbi, functionName: 'takeSeat', args: [BigInt(squadId)] }) });
  if (friend) {
    calls.push({ to: cfg.squad, data: encodeFunctionData({ abi: squadAbi, functionName: 'coverSeat', args: [BigInt(squadId), friend as `0x${string}`] }) });
  }
  return calls;
}

/** Anyone can pay everyone back once a squad has missed its deadline. */
export function refundCall(cfg: AppConfig, squadId: string): Call {
  return { to: cfg.squad!, data: encodeFunctionData({ abi: squadAbi, functionName: 'refund', args: [BigInt(squadId)] }) };
}

/**
 * The buy for a full squad. On the testnet the "router" is a stand-in that hands over the test stock at
 * the live price, so `priceUsd` (per share) decides how much stock the pot buys. On Base the app will
 * ask for Velora calldata instead.
 */
export function fillCall(
  cfg: AppConfig,
  squadId: string,
  stockToken: string,
  potUsdc: bigint,
  stockDecimals: number,
  priceUsd: number,
): Call {
  if (!cfg.router || !cfg.usdc || !cfg.squad) throw new Error('Squads aren’t set up on the server yet.');
  if (!cfg.testnet) throw new Error('Filling on Base mainnet isn’t switched on yet.');
  if (!(priceUsd > 0)) throw new Error('No live price for this stock yet. Try again in a moment.');
  // Stock out = dollars in / price, in the stock token's own decimals. Done in integers so it never rounds up.
  const microPrice = BigInt(Math.round(priceUsd * 1e6));
  const out = (potUsdc * 10n ** BigInt(stockDecimals)) / microPrice;
  if (out === 0n) throw new Error('Price is out of range for this squad.');
  const swapData = encodeFunctionData({
    abi: routerAbi,
    functionName: 'swap',
    args: [cfg.usdc as `0x${string}`, potUsdc, stockToken as `0x${string}`, out, cfg.squad as `0x${string}`],
  });
  // The pot is in 6-decimals USDC; `out` for 6-decimal dollars over a 6-decimal price is already in stock units.
  const minOut = (out * 99n) / 100n;
  return {
    to: cfg.squad,
    data: encodeFunctionData({ abi: squadAbi, functionName: 'fill', args: [BigInt(squadId), swapData, minOut, 0n, '0x', 0n] }),
  };
}
