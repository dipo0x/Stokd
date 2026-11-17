/**
 * The latest swaps in a stock's USDC pool on Base, from GeckoTerminal (public, no key): every buy and
 * sell by anyone, worldwide, not just Stokd users. Cached for a few seconds so many phones share one fetch.
 */
import { shared } from '../cache.js';

export type Trade = {
  time: string;
  side: 'buy' | 'sell';
  /** Dollar value of the swap. */
  usd: number;
  /** Dollars per share at that swap. */
  price: number | null;
  /** Shares bought or sold. */
  shares: number;
  /** The wallet that sent it, shortened by the app. */
  trader: string;
  tx: string;
};

type Row = {
  attributes: {
    block_timestamp: string;
    tx_hash: string;
    tx_from_address: string;
    from_token_address: string;
    to_token_address: string;
    from_token_amount: string;
    to_token_amount: string;
    price_from_in_usd: string;
    price_to_in_usd: string;
    volume_in_usd: string;
    is_anomalous?: boolean;
  };
};

export function recentTrades(pair: string, token: string, limit = 40): Promise<Trade[]> {
  return shared(`trades:${pair.toLowerCase()}`, 8, async () => {
    const res = await fetch(`https://api.geckoterminal.com/api/v2/networks/base/pools/${pair}/trades`, {
      headers: { accept: 'application/json', 'user-agent': 'stokd-backend' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`GeckoTerminal ${res.status}`);
    const rows = ((await res.json()) as { data?: Row[] }).data ?? [];
    const t = token.toLowerCase();
    return rows
      .filter((r) => !r.attributes.is_anomalous)
      .map(({ attributes: a }): Trade => {
        // Selling means the stock is what leaves the wallet.
        const sell = a.from_token_address.toLowerCase() === t;
        return {
          time: a.block_timestamp,
          side: sell ? 'sell' : 'buy',
          usd: Number(a.volume_in_usd),
          price: Number(sell ? a.price_from_in_usd : a.price_to_in_usd) || null,
          shares: Number(sell ? a.from_token_amount : a.to_token_amount),
          trader: a.tx_from_address,
          tx: a.tx_hash,
        };
      })
      .slice(0, limit);
  });
}
