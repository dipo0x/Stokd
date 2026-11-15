import { createPublicClient, http } from 'viem';
import { base, baseSepolia } from 'viem/chains';

import { env } from '../env.js';

/** The chain the squad contracts are on: Base mainnet, or Base Sepolia while squads are being tested. */
export const chain = env.SQUAD_CHAIN_ID === 84532 ? baseSepolia : base;

export const publicClient = createPublicClient({
  chain,
  transport: http(env.RPC_URL, { batch: true, retryCount: 3 }),
});
