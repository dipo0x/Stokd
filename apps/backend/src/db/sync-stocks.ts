/**
 * Runs the stock-list sync once, by hand. The API also does this on start and every six hours;
 * see src/market/sync.ts for where the data comes from.
 *
 *   pnpm --filter @stokd/backend db:sync-stocks
 */
import { syncStocks } from '../market/sync.js';
import { sqlClient } from './client.js';

const result = await syncStocks();
console.log(`Synced ${result.stocks} tokenized stocks, ${result.withFeed} with a Chainlink feed.`);
await sqlClient.end();
