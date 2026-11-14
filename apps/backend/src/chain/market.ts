import { createPublicClient, http } from 'viem';
import { base } from 'viem/chains';

import { env } from '../env.js';

/** Base mainnet, read-only: tokenized stocks and their Chainlink feeds exist only there. */
export const marketClient = createPublicClient({
  chain: base,
  transport: http(env.MARKET_RPC_URL, { batch: true, retryCount: 3 }),
});
