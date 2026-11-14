import { cached, getJson } from './fetch.js';

/** One record from Coinbase's public Tokenized Stocks API. */
export type TokenRecord = {
  contract_address: string;
  symbol: string;
  name: string;
  decimals: number;
  description?: string;
  icon_url?: string;
  isin?: string;
  adgm_isin?: string;
  multiplier?: number;
  total_supply?: number;
  first_mint_date?: string;
  nav_price?: number;
  nav_price_updated_at?: string;
  paused_features?: string[];
};

const API = 'https://api.coinbase.com/v1/tokenized-stocks';

/**
 * Every tokenized stock, keyed by lowercased contract address. Refreshed hourly. A plain object, not a
 * Map: the shared cache stores JSON, and a Map would come back from it empty.
 */
async function allTokens() {
  return cached('coinbase:tokens:v2', 60 * 60_000, async () => {
    const out: Record<string, TokenRecord> = {};
    let page: string | undefined;
    do {
      const url = new URL(API);
      url.searchParams.set('page_size', '500');
      if (page) url.searchParams.set('page_token', page);
      const body = await getJson<{ tokens: TokenRecord[]; next_page_token?: string }>(url.toString());
      for (const t of body.tokens) out[t.contract_address.toLowerCase()] = t;
      page = body.next_page_token || undefined;
    } while (page);
    return out;
  });
}

export async function tokenInfo(address: string): Promise<TokenRecord | null> {
  const all = await allTokens();
  return all?.[address.toLowerCase()] ?? null;
}
