/**
 * Where each issuer's tokens come from. Never a ticker search: every mint is from the issuer's own list, then
 * confirmed by Jupiter's verified token list carrying that issuer's tag. A mint that fails either is not offered.
 *
 *   Ondo      pinned from Ondo's published token list (ondoMints.ts, linked from docs.ondo.finance/addresses),
 *             with each token's ISIN.
 *   Backpack  Backpack's own exchange API (api.backpack.exchange/api/v1/assets): "<TICKER>.US" assets with a
 *             Solana contract that Backpack has opened for deposit and withdrawal. Backpack publishes no ISIN,
 *             so these match Coinbase rows by the ticker in Backpack's own symbol.
 *   xStocks   the issuer's public catalog, with ISIN (xstocks/index.ts).
 */
import { shared } from '../cache.js';
import { log as rootLog } from '../env.js';
import { jupiter, json, type JupToken } from '../xstocks/index.js';
import { ONDO_SOLANA } from './ondoMints.js';

const log = rootLog.child({ mod: 'equivalents-catalog' });

export type Candidate = {
  issuer: 'ondo' | 'backpack';
  mint: string;
  symbol: string;
  name: string;
  ticker: string;
  isin: string | null;
  decimals: number;
  logo: string | null;
};

const confirmed = (t: JupToken | undefined, tag: string): t is JupToken & { tags?: string[]; isVerified?: boolean } => {
  const x = t as (JupToken & { tags?: string[]; isVerified?: boolean }) | undefined;
  return !!x && x.isVerified === true && !!x.tags?.includes(tag);
};

/** Ondo's Solana tokens that Jupiter also lists as verified Ondo tokens. About 470. */
export function ondoCandidates(): Promise<Candidate[]> {
  return shared('equiv:ondo:catalog:v1', 6 * 3600, async () => {
    const market = await jupiter(ONDO_SOLANA.map((r) => r[3]), 2500);
    const out: Candidate[] = [];
    for (const [symbol, ticker, isin, mint, name] of ONDO_SOLANA) {
      const t = market.get(mint);
      if (!confirmed(t, 'ondo')) continue;
      out.push({ issuer: 'ondo', mint, symbol, name, ticker, isin: isin || null, decimals: t.decimals, logo: t.icon ?? null });
    }
    if (out.length < ONDO_SOLANA.length * 0.8) log.warn({ confirmed: out.length, pinned: ONDO_SOLANA.length }, 'few Ondo mints confirmed by Jupiter');
    return out;
  });
}

type BackpackAsset = {
  symbol: string;
  displayName: string;
  tokens: { blockchain: string; contractAddress: string | null; nativeDecimals: number; depositEnabled: boolean; withdrawEnabled: boolean }[];
};

/** Backpack Securities' live Solana stock tokens. About 95. */
export function backpackCandidates(): Promise<Candidate[]> {
  return shared('equiv:backpack:catalog:v1', 6 * 3600, async () => {
    const assets = await json<BackpackAsset[]>('https://api.backpack.exchange/api/v1/assets', { headers: { accept: 'application/json', 'user-agent': 'stokd-backend' } });
    const listed = assets.flatMap((a) => {
      if (!/^[A-Z][A-Z0-9.]{0,9}\.US$/.test(a.symbol)) return [];
      const sol = a.tokens.find((t) => t.blockchain === 'Solana' && t.contractAddress && t.depositEnabled && t.withdrawEnabled);
      return sol ? [{ ticker: a.symbol.slice(0, -3), name: a.displayName, mint: sol.contractAddress!, decimals: sol.nativeDecimals }] : [];
    });
    const market = await jupiter(listed.map((l) => l.mint), 2500);
    return listed.flatMap((l): Candidate[] => {
      const t = market.get(l.mint);
      if (!confirmed(t, 'backpack') || t.decimals !== l.decimals) return [];
      return [{ issuer: 'backpack', mint: l.mint, symbol: l.ticker, name: l.name, ticker: l.ticker, isin: null, decimals: l.decimals, logo: t.icon ?? null }];
    });
  });
}
