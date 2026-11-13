import { createPublicClient, http } from 'viem';
import { base, baseSepolia } from 'viem/chains';

import { env } from '../env.js';

export const chain = env.CHAIN_ID === base.id ? base : baseSepolia;

export const publicClient = createPublicClient({
  chain,
  transport: http(env.RPC_URL, { batch: true, retryCount: 3 }),
});
