/** Every issuer's equivalent tokens held at a Solana address, valued at Jupiter's price. Read live from Solana. */
import { env } from '../env.js';
import { solanaRpc } from '../providers/alchemy.js';
import { HttpError } from '../http.js';
import { issuerCatalog, jupiter, json, type JupToken } from '../xstocks/index.js';
import { backpackCandidates, ondoCandidates } from './catalog.js';
import { ISSUER_NAME, type Issuer } from './index.js';

const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';

type ParsedAccount = { account: { data: { parsed: { info: { mint: string; tokenAmount: { amount: string; uiAmountString: string } } } } } };

export async function equivalentHoldings(solana: string) {
  const res = await json<{ result?: { value: ParsedAccount[] }; error?: { message: string } }>(await solanaRpc(), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getTokenAccountsByOwner', params: [solana, { programId: TOKEN_2022 }, { encoding: 'jsonParsed' }] }),
  });
  if (res.error) throw new HttpError(502, 'solana_rpc', res.error.message);
  const [ondo, backpack, xs] = await Promise.all([ondoCandidates().catch(() => []), backpackCandidates().catch(() => []), issuerCatalog().catch(() => [])]);
  const known = new Map<string, { issuer: Issuer; symbol: string; ticker: string; name: string; logo: string | null }>();
  for (const c of [...ondo, ...backpack]) known.set(c.mint, { issuer: c.issuer, symbol: c.symbol, ticker: c.ticker, name: c.name, logo: c.logo });
  for (const x of xs) known.set(x.mint, { issuer: 'xstocks', symbol: x.symbol, ticker: x.symbol.replace(/x$/, ''), name: x.name, logo: x.logo });
  const held = (res.result?.value ?? []).map((a) => a.account.data.parsed.info).filter((i) => known.has(i.mint) && BigInt(i.tokenAmount.amount) > 0n);
  const prices = held.length ? await jupiter(held.map((h) => h.mint)) : new Map<string, JupToken>();
  return held.map((h) => {
    const k = known.get(h.mint)!;
    // The RPC's UI amount already applies the token's shares-per-token multiplier; Jupiter prices that unit.
    const shares = Number(h.tokenAmount.uiAmountString);
    const price = prices.get(h.mint)?.usdPrice ?? null;
    return { ...k, issuerName: ISSUER_NAME[k.issuer], mint: h.mint, shares, price, value: price != null ? shares * price : null };
  });
}
