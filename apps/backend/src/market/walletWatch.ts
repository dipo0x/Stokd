/**
 * Live wallet updates. Alchemy's Address Activity webhook and Moralis's stream both call the API the moment an
 * ERC-20 moves in or out of a Stokd wallet on Base. Either is enough; with both set, each event arrives twice and is
 * acted on once (the push is keyed by transaction and log, and dropping a cache twice is harmless).
 *
 * On each move: the wallet's cached transfers and positions are dropped, so the next look at Activity or the
 * portfolio is current instead of up to 20 seconds old, and the owner gets a push for money or stock arriving.
 * Moves to and from Stokd's own contracts are left to the indexer, which already tells people about squads.
 */
import { inArray } from 'drizzle-orm';

import { drop } from '../cache.js';
import { db, schema } from '../db/client.js';
import { env, log as rootLog } from '../env.js';
import { formatUsdc } from '../money.js';
import { alchemyWatch, type WatchedTransfer } from '../providers/alchemy.js';
import { moralisWatch } from '../providers/moralis.js';
import { notifyUsers } from '../push/expo.js';
import { BASE_USDC } from './dex.js';
import { MARKET_CHAIN_ID } from './sync.js';

const log = rootLog.child({ mod: 'wallet-watch' });

/** Cache keys that hold a wallet's on-chain view; dropped when it changes. */
export const walletKeys = (address: string) => [`activity:mv:mainnet:${address}`, `positions:${address}`];

/** Starts watching these wallets on every provider that is set up. Never throws: a missed watch only costs liveness. */
export async function watchWallets(addresses: string[]): Promise<void> {
  const list = [...new Set(addresses.map((a) => a.toLowerCase()))];
  if (list.length === 0) return;
  // Both providers take a few hundred addresses per request.
  for (let i = 0; i < list.length; i += 500) {
    const chunk = list.slice(i, i + 500);
    await Promise.all([
      alchemyWatch(chunk).catch((err) => log.warn({ err: (err as Error).message }, 'alchemy watch failed')),
      moralisWatch(chunk).catch((err) => log.warn({ err: (err as Error).message }, 'moralis watch failed')),
    ]);
  }
}

/** Acts on transfers reported by a webhook. Returns how many touched a Stokd wallet. */
export async function onWalletTransfers(transfers: WatchedTransfer[]): Promise<number> {
  if (transfers.length === 0) return 0;
  const ours = new Set([env.SQUAD_ADDRESS, env.BOOST_ADDRESS, env.ALLOWANCE_ADDRESS].filter(Boolean).map((a) => String(a).toLowerCase()));
  const involved = [...new Set(transfers.flatMap((t) => [t.from, t.to]))];
  const people = await db.select({ id: schema.users.id, address: schema.users.address }).from(schema.users).where(inArray(schema.users.address, involved));
  if (people.length === 0) return 0;
  const byAddress = new Map(people.map((p) => [p.address.toLowerCase(), p.id]));

  const tokens = [...new Set(transfers.map((t) => t.token))].filter((t) => t !== BASE_USDC.toLowerCase());
  const stocks = tokens.length
    ? await db
        .select({ address: schema.stocks.address, symbol: schema.stocks.symbol, chainId: schema.stocks.chainId })
        .from(schema.stocks)
        .where(inArray(schema.stocks.address, tokens))
    : [];
  const symbolOf = new Map(stocks.filter((s) => s.chainId === MARKET_CHAIN_ID).map((s) => [s.address.toLowerCase(), s.symbol.replace(/c$/, '')]));

  let touched = 0;
  const dropped = new Set<string>();
  for (const t of transfers) {
    for (const side of [t.from, t.to]) {
      if (!byAddress.has(side) || dropped.has(side)) continue;
      dropped.add(side);
      await Promise.all(walletKeys(side).map((k) => drop(k)));
    }
    const receiver = byAddress.get(t.to);
    if (!byAddress.has(t.from) && !receiver) continue;
    touched++;
    // Arrivals only, and not squad payouts or refunds (the indexer already pushes those).
    if (!receiver || ours.has(t.from) || t.raw <= 0n || t.from === t.to) continue;
    const isUsdc = t.token === BASE_USDC.toLowerCase();
    const symbol = symbolOf.get(t.token);
    if (!isUsdc && !symbol) continue; // a token Stokd doesn't list: often spam, never worth a buzz
    const amount = isUsdc ? formatUsdc(t.raw) : `${(Number(t.raw) / 10 ** t.decimals).toLocaleString('en-US', { maximumFractionDigits: 4 })} ${symbol}`;
    await notifyUsers(`wallet:${t.hash}:${t.logIndex}`, [receiver], {
      title: isUsdc ? 'Money in' : `${symbol} received`,
      body: `${amount} arrived in your Stokd wallet.`,
      data: { kind: 'wallet_moved', hash: t.hash },
    }).catch((err) => log.warn({ err: (err as Error).message }, 'wallet push failed'));
  }
  return touched;
}
