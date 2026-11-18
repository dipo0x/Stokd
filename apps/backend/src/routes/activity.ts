import { and, desc, eq, inArray, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { requireAuth } from '../auth/session.js';
import { shared } from '../cache.js';
import { db, schema } from '../db/client.js';
import { env } from '../env.js';
import { parse } from '../http.js';
import { BASE_USDC } from '../market/dex.js';

const SEPOLIA_USDC = '0x036cbd53842c5426634e7929541ec2318f3dcf7e';

const NETWORKS = {
  mainnet: { chainId: 8453, explorer: 'https://base.blockscout.com', usdc: BASE_USDC as string },
  testnet: {
    chainId: 84532,
    explorer: 'https://base-sepolia.blockscout.com',
    usdc: (env.SQUAD_CHAIN_ID === 84532 && env.USDC_ADDRESS ? env.USDC_ADDRESS : SEPOLIA_USDC).toLowerCase(),
  },
} as const;

export type ActivityItem = {
  id: string;
  kind: 'filled' | 'boost' | 'deposit' | 'withdrawal' | 'refund' | 'seat' | 'sale';
  /** Where it stands: done, still waiting, or undone (a refunded seat). */
  status: 'completed' | 'pending' | 'reversed';
  /** Signed dollars for money moves (in positive, out negative), used for the in and out totals. */
  value?: number;
  title: string;
  subtitle: string;
  amount: string;
  amountNote?: string;
  pending?: boolean;
  at: string;
  /** Stock ticker, with its logo, for anything about a stock or a squad. */
  ticker?: string;
  icon?: string | null;
  /** Set on money moving in or out, so the app can show the network's logo. */
  network?: 'base' | 'base-sepolia';
};

const usd = (units: bigint) =>
  `$${(Number(units) / 1e6).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

type Transfer = Record<string, any>;

/**
 * This wallet's token movements from the chain's block explorer, sorted into: USDC in (deposit), USDC
 * out to anywhere that isn't a Stokd contract (withdrawal) and stock tokens leaving (sale). Moves to and
 * from the squad and boost contracts are skipped here because Stokd's own records already show them.
 * Null if the explorer can't be reached.
 */
async function movements(
  network: keyof typeof NETWORKS,
  address: string,
  stockSymbols: Map<string, string>,
  stockIcons: Map<string, string | null>,
): Promise<ActivityItem[] | null> {
  const n = NETWORKS[network];
  const mine = address.toLowerCase();
  const ours = new Set([env.SQUAD_ADDRESS, env.BOOST_ADDRESS].filter(Boolean).map((a) => String(a).toLowerCase()));
  try {
    const res = await fetch(`${n.explorer}/api/v2/addresses/${address}/token-transfers?type=ERC-20`, {
      signal: AbortSignal.timeout(8000),
      headers: { accept: 'application/json' },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { items?: Transfer[] };
    const out: ActivityItem[] = [];
    for (const t of json.items ?? []) {
      const token = String(t.token?.address_hash ?? t.token?.address ?? '').toLowerCase();
      const to = String(t.to?.hash ?? '').toLowerCase();
      const from = String(t.from?.hash ?? '').toLowerCase();
      const raw = BigInt(t.total?.value ?? '0');
      if (raw <= 0n || (from !== mine && to !== mine) || from === to) continue;
      const id = `${t.transaction_hash ?? t.tx_hash}-${t.log_index ?? 0}`;
      const at = new Date(t.timestamp ?? Date.now()).toISOString();

      if (token === n.usdc) {
        if (to === mine && !ours.has(from)) {
          out.push({ id: `dep-${id}`, kind: 'deposit', title: 'Money in', subtitle: `From ${short(from)}`, network: network === 'mainnet' ? 'base' : 'base-sepolia', amount: `+${usd(raw)}`, value: Number(raw) / 1e6, status: 'completed', at });
        } else if (from === mine && !ours.has(to)) {
          out.push({ id: `wd-${id}`, kind: 'withdrawal', title: 'Money out', subtitle: `To ${short(to)}`, network: network === 'mainnet' ? 'base' : 'base-sepolia', amount: `−${usd(raw)}`, value: -Number(raw) / 1e6, status: 'completed', at });
        }
      } else if (from === mine && stockSymbols.has(token) && !ours.has(to)) {
        const decimals = Number(t.total?.decimals ?? t.token?.decimals ?? 18);
        const ticker = stockSymbols.get(token)!.replace(/c$/, '');
        const shares = Number(raw) / 10 ** decimals;
        out.push({
          id: `sale-${id}`,
          kind: 'sale',
          title: `Sent ${ticker}`,
          ticker,
          icon: stockIcons.get(token) ?? null,
          subtitle: `To ${short(to)}`,
          amount: `−${shares.toLocaleString('en-US', { maximumFractionDigits: 4 })} ${ticker}`,
          status: 'completed',
          at,
        });
      }
    }
    return out;
  } catch {
    return null;
  }
}

/** The signed-in wallet's history: money in, seats paid, squads that filled and refunds. Newest first. */
export async function activityRoutes(app: FastifyInstance) {
  app.register(async (authed) => {
    authed.addHook('preHandler', requireAuth);

    authed.get('/v1/me/activity', async (req) => {
      const { network } = parse(z.object({ network: z.enum(['mainnet', 'testnet']).default('mainnet') }), req.query);
      return loadActivity(network, req.address);
    });
  });
}

/** Everything that happened to a wallet on one network, newest first. Also feeds the emailed statement. */
export async function loadActivity(network: keyof typeof NETWORKS, wallet: string) {
  const n = NETWORKS[network];
  const address = wallet.toLowerCase();

  const stockSymbols = new Map<string, string>();
  try {
    const map = env.TESTNET_STOCKS ? (JSON.parse(env.TESTNET_STOCKS) as Record<string, string>) : {};
    for (const [sym, addr] of Object.entries(map)) stockSymbols.set(addr.toLowerCase(), sym);
  } catch {
    // No stand-in names; the stock list may still know the symbols.
  }
  const listed = await db
    .select({ address: schema.stocks.address, symbol: schema.stocks.symbol, icon: schema.stocks.icon })
    .from(schema.stocks)
    .where(eq(schema.stocks.chainId, n.chainId));
  const stockIcons = new Map<string, string | null>();
  for (const l of listed) {
    if (l.symbol) stockSymbols.set(l.address.toLowerCase(), l.symbol);
    stockIcons.set(l.address.toLowerCase(), l.icon ?? null);
  }

  const dep = await shared(`activity:mv:${network}:${address}`, 20, () => movements(network, address, stockSymbols, stockIcons));
  const items: ActivityItem[] = [...(dep ?? [])];

  // Squad events live on the squad chain, which is the testnet while we test.
  if (env.SQUAD_CHAIN_ID === n.chainId) {
    const rows = await db
      .select({
        squadId: schema.seats.squadId,
        member: schema.seats.member,
        payer: schema.seats.payer,
        amount: schema.seats.amount,
        shares: schema.seats.shares,
        refunded: schema.seats.refunded,
        takenAt: schema.seats.takenAt,
        txHash: schema.seats.txHash,
        status: schema.squads.status,
        stock: schema.squads.stock,
        filledAt: schema.squads.filledAt,
        refundedAt: schema.squads.refundedAt,
        symbol: schema.stocks.symbol,
        icon: schema.stocks.icon,
        decimals: schema.stocks.decimals,
      })
      .from(schema.seats)
      .innerJoin(
        schema.squads,
        and(eq(schema.squads.chainId, schema.seats.chainId), eq(schema.squads.squadId, schema.seats.squadId)),
      )
      .leftJoin(
        schema.stocks,
        and(eq(schema.stocks.chainId, schema.squads.chainId), eq(schema.stocks.address, schema.squads.stock)),
      )
      .where(and(eq(schema.seats.chainId, n.chainId), or(eq(schema.seats.member, address), eq(schema.seats.payer, address))))
      .orderBy(desc(schema.seats.takenAt))
      .limit(100);

    // Handles of friends whose seats this wallet covered, or who covered this wallet's.
    const others = [...new Set(rows.flatMap((r) => [r.member, r.payer]).filter((a) => a !== address))];
    const names = new Map<string, string>();
    if (others.length) {
      const people = await db
        .select({ address: schema.users.address, handle: schema.users.handle })
        .from(schema.users)
        .where(inArray(schema.users.address, others));
      for (const u of people) if (u.handle) names.set(u.address, `@${u.handle}`);
    }

    for (const r of rows) {
      const mine = r.member === address;
      const paidByMe = r.payer === address;
      const friend = names.get(mine ? r.payer : r.member) ?? short(mine ? r.payer : r.member);
      const ticker = (r.symbol ?? stockSymbols.get(r.stock.toLowerCase()) ?? 'Stock').replace(/c$/, '');
      const amount = BigInt(r.amount);
      items.push({
        id: `seat-${r.squadId}-${r.txHash}`,
        kind: 'seat',
        title: mine ? `Joined ${ticker} squad` : `Covered ${friend}'s ${ticker} seat`,
        ticker,
        icon: r.icon ?? null,
        subtitle: !mine ? (r.status === 'open' ? 'Waiting for the squad to fill' : 'Seat paid for a friend') : !paidByMe ? `Covered by ${friend}` : r.status === 'open' ? 'Waiting for the squad to fill' : 'Seat paid',
        // Money only leaves this wallet when it was this wallet that paid.
        amount: paidByMe ? `−${usd(amount)}` : usd(amount),
        ...(paidByMe && { value: -Number(amount) / 1e6 }),
        status: r.status === 'open' ? 'pending' : r.status === 'refunded' || r.refunded ? 'reversed' : 'completed',
        pending: r.status === 'open',
        at: r.takenAt.toISOString(),
      });
      if (mine && r.status === 'filled' && r.filledAt) {
        const decimals = r.decimals ?? 18;
        const shares = r.shares ? Number(BigInt(r.shares)) / 10 ** decimals : null;
        items.push({
          id: `fill-${r.squadId}`,
          kind: 'filled',
          title: `${ticker} squad filled`,
        ticker,
        icon: r.icon ?? null,
          subtitle: 'Your share was sent to your wallet',
          amount:
            shares === null
              ? usd(amount)
              : `+${shares.toLocaleString('en-US', { maximumFractionDigits: 4 })} ${ticker}`,
          amountNote: usd(amount),
          status: 'completed',
          at: r.filledAt.toISOString(),
        });
      }
      if (paidByMe && (r.status === 'refunded' || r.refunded)) {
        items.push({
          id: `refund-${r.squadId}-${r.member}`,
          kind: 'refund',
          title: `${ticker} squad refunded`,
        ticker,
        icon: r.icon ?? null,
          subtitle: 'Seat paid back in full',
          amount: `+${usd(amount)}`,
          value: Number(amount) / 1e6,
          status: 'completed',
          at: (r.refundedAt ?? r.takenAt).toISOString(),
        });
      }
    }
  }

  items.sort((a, b) => b.at.localeCompare(a.at));
  return { items, depositsOk: dep !== null };
}
