import { createPublicClient, http } from 'viem';
import { base } from 'viem/chains';

import { env } from '../env.js';

/** Base mainnet, read-only: tokenized stocks and their Chainlink feeds exist only there. */
export const marketClient = createPublicClient({
  chain: base,
  // Every RPC call times out; reads are idempotent, so viem retries them with exponential backoff
  // (300ms, 600ms), capped at two retries so a struggling RPC isn't stormed.
  transport: http(env.MARKET_RPC_URL, { batch: true, timeout: 10_000, retryCount: 2, retryDelay: 300 }),
});
