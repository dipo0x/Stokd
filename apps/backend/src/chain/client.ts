import { createPublicClient, http } from 'viem';
import { base, baseSepolia } from 'viem/chains';

import { env } from '../env.js';

/** The chain the squad contracts are on: Base mainnet, or Base Sepolia while squads are being tested. */
export const chain = env.SQUAD_CHAIN_ID === 84532 ? baseSepolia : base;

export const publicClient = createPublicClient({
  chain,
  // Every RPC call times out; reads are idempotent, so viem retries them with exponential backoff
  // (300ms, 600ms), capped at two retries so a struggling RPC isn't stormed.
  transport: http(env.RPC_URL, { batch: true, timeout: 10_000, retryCount: 2, retryDelay: 300 }),
});
