import { createPublicClient, http } from 'viem';
import { base } from 'viem/chains';

import { env } from '../env.js';

/** Base mainnet. Stokd has no testnet mode. */
export const chain = base;

export const publicClient = createPublicClient({
  chain,
  transport: http(env.RPC_URL, { batch: true, retryCount: 3 }),
});
