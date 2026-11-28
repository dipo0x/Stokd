import { createPublicClient, fallback, http } from 'viem';
import { base, baseSepolia } from 'viem/chains';

import { env } from '../env.js';
import { alchemyRpcUrl } from '../providers/alchemy.js';

/** The chain the squad contracts are on: Base mainnet, or Base Sepolia while squads are being tested. */
export const chain = env.SQUAD_CHAIN_ID === 84532 ? baseSepolia : base;

// Every RPC call times out; reads are idempotent, so viem retries them with exponential backoff
// (300ms, 600ms), capped at two retries so a struggling RPC isn't stormed.
const opts = { batch: true, timeout: 10_000, retryCount: 2, retryDelay: 300 } as const;

/**
 * Alchemy first when there is a key (higher limits than the public endpoint), then RPC_URL. viem moves on to the
 * next one when a call fails, so either being down slows nothing for long.
 */
export function baseTransport(chainId: 8453 | 84532, configured: string) {
  const alchemy = alchemyRpcUrl(chainId);
  if (!alchemy || alchemy === configured) return http(configured, opts);
  // Ranked once a minute by how often each answers and how fast, so if Alchemy fails (say Base isn't switched on for
  // the app yet) it drops behind RPC_URL instead of costing every call a failed round trip first.
  return fallback([http(alchemy, opts), http(configured, opts)], { rank: { interval: 60_000, sampleCount: 5, timeout: 3_000 } });
}

export const publicClient = createPublicClient({ chain, transport: baseTransport(env.SQUAD_CHAIN_ID, env.RPC_URL) });
