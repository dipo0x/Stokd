import { createPublicClient } from 'viem';
import { base } from 'viem/chains';

import { env } from '../env.js';
import { baseTransport } from './client.js';

/** Base mainnet, read-only: tokenized stocks and their Chainlink feeds exist only there. Alchemy first when set. */
export const marketClient = createPublicClient({ chain: base, transport: baseTransport(8453, env.MARKET_RPC_URL) });
