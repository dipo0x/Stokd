/**
 * Real creations and redemptions of Coinbase stock tokens on Base, and how total supply moves.
 *
 *   Supply     every 5 minutes, Coinbase's public token list (`total_supply` per token). A row goes into
 *              `stock_supply` only when a token's supply changed, and `stocks.total_supply` is kept current.
 *   Flows      for every token that has ever been minted, its ERC-20 Transfer logs from and to the zero
 *              address on Base, read incrementally from a per-token cursor through the keyless PublicNode
 *              RPC (at most 10 addresses and 50,000 blocks per eth_getLogs; Base makes a block every 0.2 s,
 *              so 50,000 blocks is about 2.8 hours). The first run backfills the last 7 days, paced.
 *
 * What the chain shows (checked on live transactions, Nov 2026):
 *   creation    Transfer(0x0 -> receiver) on the token, plus an event on the supply manager. Counted once,
 *               for the receiver.
 *   redemption  Transfer(holder -> supply manager) then Transfer(supply manager -> 0x0) in the same
 *               transaction. Counted once, for the holder (the burn is the event; the transfer to the
 *               manager only names who redeemed).
 */
import { and, desc, eq, gte, isNotNull, like, or, sql } from 'drizzle-orm';
import { createPublicClient, http, type Hex } from 'viem';
import { base } from 'viem/chains';

import { forget } from '../cache.js';
import { db, schema } from '../db/client.js';
import { log as rootLog } from '../env.js';
import { allTokens, MARKET_CHAIN_ID } from './sync.js';

const log = rootLog.child({ mod: 'flows' });

export const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
/** Coinbase's token supply manager on Base (from GET /v1/tokenized-stocks/chains). */
export const SUPPLY_MANAGER = '0xd1ca4dacdf3231011d175351f1f02d15c7c5664c';
const ZERO_TOPIC = `0x${'0'.repeat(64)}` as Hex;
const MANAGER_TOPIC = `0x${'0'.repeat(24)}${SUPPLY_MANAGER.slice(2)}` as Hex;

const RPC = 'https://base-rpc.publicnode.com';
const MAX_ADDRESSES = 10;
const MAX_BLOCKS = 50_000n;
const BACKFILL_DAYS = 7;
/** Blocks left alone at the head, in case of a short reorg (6 s at 0.2 s blocks). */
const CONFIRMATIONS = 30n;
/** RPC calls one pass may make; the rest wait for the next pass, a minute later. */
const CALLS_PER_PASS = 120;
const CALL_GAP_MS = 250;

const rpc = createPublicClient({ chain: base, transport: http(RPC, { timeout: 30_000, retryCount: 2, retryDelay: 1_000 }) });

// ---------------------------------------------------------------- decoding (pure)

export type RawLog = {
  address: string;
  topics: string[];
  data: string;
  blockNumber: string;
  transactionHash: string;
  logIndex: string;
  /** PublicNode includes the block's time (hex seconds) on each log. */
  blockTimestamp?: string;
  removed?: boolean;
};

export type Transfer = {
  token: string;
  from: string;
  to: string;
  amount: bigint;
  block: bigint;
  /** Unix seconds, when the RPC gave it. */
  time: number | null;
  txHash: string;
  logIndex: number;
};

const topicAddress = (t: string) => `0x${t.slice(-40)}`.toLowerCase();

/** A Transfer log, or null for anything else (wrong topic count, a non-Transfer event, a removed log). */
export function decodeTransfer(l: RawLog): Transfer | null {
  if (l.removed || l.topics.length !== 3 || l.topics[0]?.toLowerCase() !== TRANSFER_TOPIC) return null;
  const data = l.data && l.data !== '0x' ? l.data : null;
  if (!data) return null;
  return {
    token: l.address.toLowerCase(),
    from: topicAddress(l.topics[1]!),
    to: topicAddress(l.topics[2]!),
    amount: BigInt(data),
    block: BigInt(l.blockNumber),
    time: l.blockTimestamp ? Number(BigInt(l.blockTimestamp)) : null,
    txHash: l.transactionHash.toLowerCase(),
    logIndex: Number(BigInt(l.logIndex)),
  };
}

export type Flow = {
  token: string;
  kind: 'created' | 'redeemed';
  wallet: string;
  amount: bigint;
  block: bigint;
  time: number | null;
  txHash: string;
  logIndex: number;
};

const ZERO = '0x0000000000000000000000000000000000000000';

/**
 * Mints and burns -> flows, each counted once. A burn by the supply manager is attributed to the holder
 * whose transfer to the manager it consumes: same token and amount, same transaction first (the normal
 * case), else the nearest earlier one in the window; with none found it stays with the manager.
 * Transfers to the manager are never flows by themselves.
 */
export function toFlows(transfers: Transfer[], manager = SUPPLY_MANAGER): Flow[] {
  const toManager = transfers.filter((t) => t.to === manager && t.from !== ZERO);
  const used = new Set<Transfer>();
  const out: Flow[] = [];
  const seen = new Set<string>();
  const sorted = [...transfers].sort((a, b) => (a.block === b.block ? a.logIndex - b.logIndex : a.block < b.block ? -1 : 1));
  for (const t of sorted) {
    const key = `${t.txHash}:${t.logIndex}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (t.from === ZERO && t.to !== ZERO) {
      out.push({ token: t.token, kind: 'created', wallet: t.to, amount: t.amount, block: t.block, time: t.time, txHash: t.txHash, logIndex: t.logIndex });
    } else if (t.to === ZERO && t.from !== ZERO) {
      let wallet = t.from;
      if (t.from === manager) {
        const candidates = toManager.filter((m) => !used.has(m) && m.token === t.token && m.amount === t.amount && (m.block < t.block || (m.block === t.block && m.logIndex < t.logIndex)));
        const pick = candidates.filter((m) => m.txHash === t.txHash).at(-1) ?? candidates.at(-1);
        if (pick) {
          used.add(pick);
          wallet = pick.from;
        }
      }
      out.push({ token: t.token, kind: 'redeemed', wallet, amount: t.amount, block: t.block, time: t.time, txHash: t.txHash, logIndex: t.logIndex });
    }
  }
  return out;
}

/** Groups of at most `size` tokens, those furthest behind first, so tokens at the same cursor share calls. */
export function batches<T extends { next: bigint }>(items: T[], size = MAX_ADDRESSES): T[][] {
  const sorted = [...items].sort((a, b) => (a.next === b.next ? 0 : a.next < b.next ? -1 : 1));
  const out: T[][] = [];
  for (let i = 0; i < sorted.length; i += size) out.push(sorted.slice(i, i + size));
  return out;
}

// ---------------------------------------------------------------- supply snapshots

/** Numeric strings from Postgres ("520.000000000000000000") and the API (520) compared as numbers. */
const sameSupply = (a: string | null | undefined, b: string | null | undefined) => Number(a ?? 0) === Number(b ?? 0);

/**
 * One snapshot pass: reads Coinbase's list, records each token whose supply changed (and every token
 * the first time it is seen, zero included, so a first mint has a "before"), and keeps the stocks table's
 * supply and first-mint date current. Returns how many changed.
 */
export async function syncSupply(now = new Date()): Promise<{ tokens: number; changed: number }> {
  const tokens = await allTokens();
  if (tokens.length === 0) throw new Error('Tokenized Stocks API returned no tokens');
  const latest = await db.execute<{ address: string; supply: string }>(sql`
    select distinct on (address) address, supply::text as supply
    from stock_supply where chain_id = ${MARKET_CHAIN_ID}
    order by address, at desc`);
  const last = new Map(Array.from(latest as unknown as { address: string; supply: string }[], (r) => [r.address, r.supply]));
  const stocks = await db
    .select({ address: schema.stocks.address, totalSupply: schema.stocks.totalSupply, firstMintAt: schema.stocks.firstMintAt })
    .from(schema.stocks)
    .where(eq(schema.stocks.chainId, MARKET_CHAIN_ID));
  const current = new Map(stocks.map((s) => [s.address, s]));

  const snapshots: (typeof schema.stockSupply.$inferInsert)[] = [];
  let changed = 0;
  for (const t of tokens) {
    const address = t.contract_address.toLowerCase();
    // Coinbase leaves zero-valued fields out: no total_supply means none minted.
    const supply = t.total_supply != null ? String(t.total_supply) : '0';
    if (!last.has(address) || !sameSupply(last.get(address), supply)) snapshots.push({ chainId: MARKET_CHAIN_ID, address, at: now, supply });
    const row = current.get(address);
    if (!row) continue; // syncStocks adds new listings; snapshots still start now.
    const firstMintAt = t.first_mint_date ? new Date(t.first_mint_date) : null;
    const next = t.total_supply != null ? supply : null;
    const supplyChanged = (row.totalSupply == null) !== (next == null) || !sameSupply(row.totalSupply, next);
    const mintChanged = (row.firstMintAt?.getTime() ?? null) !== (firstMintAt?.getTime() ?? null);
    if (supplyChanged || mintChanged) {
      changed++;
      await db
        .update(schema.stocks)
        .set({ totalSupply: next, firstMintAt })
        .where(and(eq(schema.stocks.chainId, MARKET_CHAIN_ID), eq(schema.stocks.address, address)));
    }
  }
  for (let i = 0; i < snapshots.length; i += 200) {
    await db.insert(schema.stockSupply).values(snapshots.slice(i, i + 200)).onConflictDoNothing();
  }
  // Supply decides a stock's state (issued or not) in the list.
  if (changed) await forget('stocks:list');
  return { tokens: tokens.length, changed };
}

// ---------------------------------------------------------------- the log worker

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms).unref?.());
const cursorName = (address: string) => `stock_flows:${address}`;
/** Where tracking of a token began: `lastBlock` is the first block read, `updatedAt` that block's time. */
const sinceName = (address: string) => `stock_flows_since:${address}`;

let calls = 0;
async function getLogs(addresses: string[], topics: (Hex | null)[], from: bigint, to: bigint): Promise<RawLog[]> {
  calls++;
  await sleep(CALL_GAP_MS);
  return (await rpc.request({
    method: 'eth_getLogs',
    params: [{ address: addresses as Hex[], topics, fromBlock: `0x${from.toString(16)}`, toBlock: `0x${to.toString(16)}` }],
  } as never)) as RawLog[];
}

/** Head block, and blocks per second measured over the last million blocks (0.2 s blocks: about 5). */
async function chainClock() {
  const head = await rpc.getBlock({ blockTag: 'latest' });
  const back = await rpc.getBlock({ blockNumber: head.number - 1_000_000n });
  const rate = 1_000_000 / Math.max(1, Number(head.timestamp - back.timestamp));
  return { head: head.number, headTime: Number(head.timestamp), rate };
}

/** Fills in block times the RPC left off the logs (one block read per distinct block). */
async function withTimes(flows: Flow[]): Promise<Flow[]> {
  const missing = [...new Set(flows.filter((f) => f.time == null).map((f) => f.block))];
  const times = new Map<bigint, number>();
  for (const n of missing) times.set(n, Number((await rpc.getBlock({ blockNumber: n })).timestamp));
  return flows.map((f) => (f.time == null ? { ...f, time: times.get(f.block) ?? null } : f));
}

async function readWindow(addresses: string[], from: bigint, to: bigint): Promise<Flow[]> {
  const mints = await getLogs(addresses, [TRANSFER_TOPIC, ZERO_TOPIC], from, to);
  const burns = await getLogs(addresses, [TRANSFER_TOPIC, null, ZERO_TOPIC], from, to);
  // Only when something was burned: who sent those tokens to the manager names the redeemer.
  const toManager = burns.length ? await getLogs(addresses, [TRANSFER_TOPIC, null, MANAGER_TOPIC], from, to) : [];
  const transfers = [...mints, ...burns, ...toManager].map(decodeTransfer).filter((t): t is Transfer => !!t);
  return withTimes(toFlows(transfers));
}

async function store(flows: Flow[]) {
  const rows = flows
    .filter((f) => f.time != null)
    .map((f) => ({
      chainId: MARKET_CHAIN_ID,
      txHash: f.txHash,
      logIndex: f.logIndex,
      address: f.token,
      kind: f.kind,
      wallet: f.wallet,
      amount: f.amount.toString(),
      blockNumber: f.block,
      blockTime: new Date(f.time! * 1000),
    }));
  for (let i = 0; i < rows.length; i += 200) await db.insert(schema.stockFlows).values(rows.slice(i, i + 200)).onConflictDoNothing();
}

async function setCursor(addresses: string[], to: bigint) {
  if (!addresses.length) return;
  await db
    .insert(schema.indexerCursors)
    .values(addresses.map((a) => ({ name: cursorName(a), chainId: MARKET_CHAIN_ID, lastBlock: to })))
    .onConflictDoUpdate({
      target: schema.indexerCursors.name,
      set: { lastBlock: sql`greatest(${schema.indexerCursors.lastBlock}, excluded.last_block)`, updatedAt: new Date() },
    });
}

/** One pass: starts tracking newly minted tokens, then reads forward from each token's cursor. */
export async function flowsPass(): Promise<{ tokens: number; calls: number; flows: number; behind: number }> {
  calls = 0;
  const tracked = await db
    .select({ address: schema.stocks.address, firstMintAt: schema.stocks.firstMintAt })
    .from(schema.stocks)
    .where(
      and(
        eq(schema.stocks.chainId, MARKET_CHAIN_ID),
        or(isNotNull(schema.stocks.firstMintAt), sql`coalesce(${schema.stocks.totalSupply}, 0) > 0`),
      ),
    );
  if (!tracked.length) return { tokens: 0, calls, flows: 0, behind: 0 };
  const clock = await chainClock();
  const head = clock.head - CONFIRMATIONS;

  const cursors = await db
    .select({ name: schema.indexerCursors.name, lastBlock: schema.indexerCursors.lastBlock })
    .from(schema.indexerCursors)
    .where(like(schema.indexerCursors.name, 'stock_flows:%'));
  const at = new Map(cursors.filter((c) => c.name.startsWith('stock_flows:')).map((c) => [c.name.slice('stock_flows:'.length), c.lastBlock]));

  // New tokens start 7 days back, or at their first mint if that is later.
  const fresh = tracked.filter((t) => !at.has(t.address));
  if (fresh.length) {
    const blockAt = (sec: number) => clock.head - BigInt(Math.ceil((clock.headTime - sec) * clock.rate));
    const floor = blockAt(clock.headTime - BACKFILL_DAYS * 86_400);
    const starts = fresh.map((t) => {
      const mint = t.firstMintAt ? blockAt(Math.floor(t.firstMintAt.getTime() / 1000)) - 3_000n : floor;
      const start = mint > floor ? mint : floor;
      return { address: t.address, start, time: new Date((clock.headTime - Number(clock.head - start) / clock.rate) * 1000) };
    });
    await db
      .insert(schema.indexerCursors)
      .values(starts.map((s) => ({ name: sinceName(s.address), chainId: MARKET_CHAIN_ID, lastBlock: s.start, updatedAt: s.time })))
      .onConflictDoNothing();
    await db
      .insert(schema.indexerCursors)
      .values(starts.map((s) => ({ name: cursorName(s.address), chainId: MARKET_CHAIN_ID, lastBlock: s.start - 1n })))
      .onConflictDoNothing();
    for (const s of starts) at.set(s.address, s.start - 1n);
  }

  let items = tracked.map((t) => ({ address: t.address, next: at.get(t.address)! + 1n })).filter((i) => i.next <= head);
  let found = 0;
  for (const group of batches(items)) {
    let from = group.reduce((m, g) => (g.next < m ? g.next : m), group[0]!.next);
    while (from <= head && calls + 3 <= CALLS_PER_PASS) {
      const to = from + MAX_BLOCKS - 1n < head ? from + MAX_BLOCKS - 1n : head;
      const flows = await readWindow(group.map((g) => g.address), from, to);
      await store(flows);
      await setCursor(group.map((g) => g.address), to);
      found += flows.length;
      for (const g of group) if (g.next <= to) g.next = to + 1n;
      from = to + 1n;
    }
    if (calls + 3 > CALLS_PER_PASS) break;
  }
  items = items.filter((i) => i.next <= head);
  return { tokens: tracked.length, calls, flows: found, behind: items.length };
}

type Log = { info: (o: object, m: string) => void; warn: (o: object, m: string) => void };

/** Supply snapshots every 5 minutes and the log worker every minute, from the API process. Never overlapping. */
export function scheduleFlows(logger: Log = log): () => void {
  let stopped = false;
  const every = (name: string, ms: number, firstMs: number, job: () => Promise<object>) => {
    let busy = false;
    const run = () => {
      if (busy || stopped) return;
      busy = true;
      job()
        .then((r) => logger.info({ job: name, ...r }, 'flows job done'))
        .catch((err) => logger.warn({ job: name, err: (err as Error).message }, 'flows job failed'))
        .finally(() => (busy = false));
    };
    const first = setTimeout(run, firstMs);
    first.unref();
    const timer = setInterval(run, ms);
    timer.unref();
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  };
  const stopSupply = every('supply', 5 * 60_000, 20_000, () => syncSupply());
  const stopLogs = every('logs', 60_000, 45_000, () => flowsPass());
  return () => {
    stopped = true;
    stopSupply();
    stopLogs();
  };
}

// ---------------------------------------------------------------- the endpoint's answer

export type FlowsView = {
  /** Whole tokens in existence now (Coinbase's figure); null when unknown. */
  supply: number | null;
  /** Net change in supply over 24 h / 7 d: from snapshots, else from tracked flows; null when neither reaches back that far. */
  supplyChange24h: number | null;
  supplyChange7d: number | null;
  /** Tokens created / redeemed in the last 24 h; null until tracking reaches back 24 h. */
  created24h: number | null;
  redeemed24h: number | null;
  recent: { kind: 'created' | 'redeemed'; wallet: string; amount: number; at: string; txHash: string }[];
  /** How far back creations and redemptions are tracked (ISO), or null when this token isn't tracked yet. */
  since: string | null;
  source: 'base-onchain';
};

const DAY = 86_400_000;

export async function flowsFor(address: string, now = Date.now()): Promise<FlowsView | null> {
  const addr = address.toLowerCase();
  const stock = await db.query.stocks.findFirst({
    where: and(eq(schema.stocks.chainId, MARKET_CHAIN_ID), eq(schema.stocks.address, addr)),
  });
  if (!stock) return null;
  const unit = 10 ** stock.decimals;
  const tokens = (raw: string | bigint) => Number(BigInt(raw)) / unit;
  const supply = stock.totalSupply != null ? Number(stock.totalSupply) : null;

  const [sinceRow] = await db
    .select({ at: schema.indexerCursors.updatedAt })
    .from(schema.indexerCursors)
    .where(eq(schema.indexerCursors.name, sinceName(addr)));
  const since = sinceRow?.at ?? null;
  const tracks = (ms: number) => since != null && since.getTime() <= now - ms;

  /** Supply as of `ms` ago: the newest snapshot at or before then; null when snapshots don't reach back. */
  const supplyAgo = async (ms: number) => {
    const [row] = await db
      .select({ supply: schema.stockSupply.supply })
      .from(schema.stockSupply)
      .where(and(eq(schema.stockSupply.chainId, MARKET_CHAIN_ID), eq(schema.stockSupply.address, addr), sql`${schema.stockSupply.at} <= ${new Date(now - ms)}`))
      .orderBy(desc(schema.stockSupply.at))
      .limit(1);
    return row ? Number(row.supply) : null;
  };

  const sums = async (ms: number) => {
    const rows = await db
      .select({ kind: schema.stockFlows.kind, total: sql<string>`coalesce(sum(${schema.stockFlows.amount}), 0)::text` })
      .from(schema.stockFlows)
      .where(and(eq(schema.stockFlows.chainId, MARKET_CHAIN_ID), eq(schema.stockFlows.address, addr), gte(schema.stockFlows.blockTime, new Date(now - ms))))
      .groupBy(schema.stockFlows.kind);
    const get = (k: string) => tokens(rows.find((r) => r.kind === k)?.total ?? '0');
    return { created: get('created'), redeemed: get('redeemed') };
  };

  const change = async (ms: number) => {
    const before = await supplyAgo(ms);
    if (supply != null && before != null) return supply - before;
    if (tracks(ms)) {
      const s = await sums(ms);
      return s.created - s.redeemed;
    }
    return null;
  };

  const [day, change24h, change7d, recent] = await Promise.all([
    tracks(DAY) ? sums(DAY) : null,
    change(DAY),
    change(7 * DAY),
    db
      .select()
      .from(schema.stockFlows)
      .where(and(eq(schema.stockFlows.chainId, MARKET_CHAIN_ID), eq(schema.stockFlows.address, addr)))
      .orderBy(desc(schema.stockFlows.blockNumber), desc(schema.stockFlows.logIndex))
      .limit(25),
  ]);

  return {
    supply,
    supplyChange24h: change24h,
    supplyChange7d: change7d,
    created24h: day?.created ?? null,
    redeemed24h: day?.redeemed ?? null,
    recent: recent.map((r) => ({
      kind: r.kind as 'created' | 'redeemed',
      wallet: r.wallet,
      amount: tokens(r.amount),
      at: r.blockTime.toISOString(),
      txHash: r.txHash,
    })),
    since: since?.toISOString() ?? null,
    source: 'base-onchain',
  };
}
