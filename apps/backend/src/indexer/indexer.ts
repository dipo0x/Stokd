/**
 * Polls Squad, Boost and Allowance logs into Postgres.
 *
 * Each batch runs in one transaction: raw logs go into `chain_events` (idempotent on
 * tx hash + log index), each newly seen log updates the read model, and the cursor
 * advances. A crash mid-batch rolls back cleanly and the batch is retried.
 *
 * Delivery is at-least-once: a batch that fails is retried from the same cursor, and a log
 * already in `chain_events` is never applied twice, so replays are harmless.
 *
 * Poison events: each log is applied inside its own savepoint. A log whose handler throws a
 * non-transient error is rolled back on its own, recorded in `chain_events` as `dead:<EventName>`
 * with the error (the dead-letter record), logged at error level, and skipped, so one bad event
 * can never wedge the indexer. To replay one after a fix: delete its `dead:` row and set the
 * cursor back below its block; everything already applied is skipped.
 *
 * Reorgs: Base has a single sequencer and reorgs past a couple of blocks are not
 * expected, so we trail the head by INDEXER_CONFIRMATIONS blocks, and a batch whose logs
 * no longer match the canonical block hashes is thrown away and fetched again.
 *
 * Only one worker indexes at a time: each batch takes a transaction-scoped advisory lock and
 * re-reads the cursor under it.
 */
import { and, eq, sql } from 'drizzle-orm';
import type { Logger } from 'pino';
import { parseEventLogs, type Address } from 'viem';

import { forget } from '../cache.js';
import { allowanceAbi, boostAbi, squadAbi } from '../chain/abi.js';
import { publicClient } from '../chain/client.js';
import { db, schema, type Tx } from '../db/client.js';
import { env } from '../env.js';
import { emailSquad, type SquadMailKind } from '../email/squadMail.js';
import { MARKET_CHAIN_ID } from '../market/sync.js';
import { notifyUsers, retryPushes, type PushMessage } from '../push/expo.js';

const CURSOR = 'stokd-core';
const MAX_RANGE = 200n; // blocks per getLogs call; public RPCs reject much wider ranges
const MIN_RANGE = 1n;
const IDLE_MS = 2_000; // Base produces a block every 2s
/** Block headers fetched at once for timestamps: backpressure on the RPC. */
const BLOCK_CONCURRENCY = 8;
/** A batch with more logs than this shrinks the next range, so one batch never grows unbounded. */
const MAX_LOGS_PER_BATCH = 500;

/** Blocks per getLogs call right now: halved when the RPC refuses a range or a batch is too big, grown back on success. */
let range = MAX_RANGE;

const abi = [...squadAbi, ...boostAbi, ...allowanceAbi];

async function fetchLogs(contracts: Address[], fromBlock: bigint, toBlock: bigint) {
  const raw = await publicClient.getLogs({ address: contracts, fromBlock, toBlock });
  // Unknown events (e.g. Ownable, ERC20) are dropped; known ones come back typed by eventName.
  return parseEventLogs({ abi, logs: raw, strict: true });
}
type IndexedLog = Awaited<ReturnType<typeof fetchLogs>>[number];

type Push = { key: string; addresses: string[]; message: PushMessage; email?: { kind: SquadMailKind; squadId: string } };

const { squads, seats, boostPools, boostGrants, allowances, allowanceStocks, allowanceRequests, allowanceBuys, users, stocks } = schema;
const chainId = env.SQUAD_CHAIN_ID;
const ts = (seconds: bigint) => new Date(Number(seconds) * 1000);
const lower = (a: Address) => a.toLowerCase();

function toJson(args: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(args).map(([k, v]) => [k, typeof v === 'bigint' ? v.toString() : v]));
}

/** Applies one new log to the read model. Returns pushes to send after commit. */
async function apply(tx: Tx, log: IndexedLog, blockTime: Date): Promise<Push[]> {
  // Exhaustive over the ABI's events; adding an event without a case is a type error.
  const txHash = log.transactionHash;

  switch (log.eventName) {
    case 'SquadCreated': {
      const a = log.args;
      await tx.insert(squads).values({
        chainId,
        squadId: a.squadId.toString(),
        creator: lower(a.creator),
        stock: lower(a.stock),
        seats: a.seats,
        seatPrice: a.seatPrice.toString(),
        deadline: ts(a.deadline),
        gate: a.gate === '0x0000000000000000000000000000000000000000' ? null : lower(a.gate),
        createdTx: txHash,
        createdAt: blockTime,
      });
      return [];
    }

    case 'SeatTaken': {
      const a = log.args;
      const squadId = a.squadId.toString();
      await tx.insert(seats).values({
        chainId,
        squadId,
        member: lower(a.member),
        payer: lower(a.payer),
        amount: a.amount.toString(),
        txHash,
        takenAt: blockTime,
      });
      const [squad] = await tx
        .update(squads)
        .set({ seatsTaken: sql`${squads.seatsTaken} + 1` })
        .where(and(eq(squads.chainId, chainId), eq(squads.squadId, squadId)))
        .returning();
      if (squad && squad.seats - squad.seatsTaken === 1) {
        return [
          {
            key: `squad:${squadId}:one-left`,
            addresses: await squadAddresses(tx, squadId, squad.creator),
            message: { title: 'One seat left', body: 'Your squad is one seat from buying.', data: { squadId } },
            email: { kind: 'one-left', squadId },
          },
        ];
      }
      return [];
    }

    case 'SquadFilled': {
      const a = log.args;
      const squadId = a.squadId.toString();
      const [squad] = await tx
        .update(squads)
        .set({
          status: 'filled',
          usdcIn: a.usdcIn.toString(),
          stockOut: a.stockOut.toString(),
          filledTx: txHash,
          filledAt: blockTime,
        })
        .where(and(eq(squads.chainId, chainId), eq(squads.squadId, squadId)))
        .returning();
      if (!squad) return [];
      return [
        {
          key: `squad:${squadId}:filled`,
          addresses: await squadAddresses(tx, squadId, squad.creator),
          message: { title: 'Squad filled', body: 'The buy went through. Your shares are in your wallet.', data: { squadId } },
          email: { kind: 'filled', squadId },
        },
      ];
    }

    case 'SharesSent': {
      const a = log.args;
      await tx
        .update(seats)
        .set({ shares: a.shares.toString() })
        .where(
          and(eq(seats.chainId, chainId), eq(seats.squadId, a.squadId.toString()), eq(seats.member, lower(a.member))),
        );
      return [];
    }

    case 'SquadRefunded': {
      const squadId = log.args.squadId.toString();
      await tx
        .update(squads)
        .set({ status: 'refunded', refundedAt: blockTime })
        .where(and(eq(squads.chainId, chainId), eq(squads.squadId, squadId)));
      await tx
        .update(seats)
        .set({ refunded: true })
        .where(and(eq(seats.chainId, chainId), eq(seats.squadId, squadId)));
      const refunded = await tx.query.squads.findFirst({ where: and(eq(squads.chainId, chainId), eq(squads.squadId, squadId)) });
      if (!refunded) return [];
      return [
        {
          key: `squad:${squadId}:refunded`,
          addresses: await squadAddresses(tx, squadId, refunded.creator),
          message: { title: 'Squad refunded', body: 'It did not fill in time. Your seat money is back in your wallet.', data: { squadId } },
          email: { kind: 'refunded', squadId },
        },
      ];
    }

    case 'PoolFunded': {
      const a = log.args;
      // A second PoolFunded for the same id is a top-up.
      await tx
        .insert(boostPools)
        .values({
          chainId,
          poolId: a.poolId.toString(),
          sponsor: lower(a.sponsor),
          stock: lower(a.stock),
          rateBps: a.rateBps,
          capPerBuyer: a.capPerBuyer.toString(),
          deposited: a.amount.toString(),
          gate: a.gate === '0x0000000000000000000000000000000000000000' ? null : lower(a.gate),
          endsAt: ts(a.endsAt),
          createdTx: txHash,
          createdAt: blockTime,
        })
        .onConflictDoUpdate({
          target: [boostPools.chainId, boostPools.poolId],
          set: { deposited: sql`${boostPools.deposited} + ${a.amount.toString()}::numeric` },
        });
      return [];
    }

    case 'BoostLocked': {
      const a = log.args;
      const poolId = a.poolId.toString();
      await tx.insert(boostGrants).values({
        chainId,
        poolId,
        squadId: a.squadId.toString(),
        member: lower(a.member),
        usdcSpent: a.usdcSpent.toString(),
        stockAmount: a.stockAmount.toString(),
        vestsAt: ts(a.vestsAt),
        lockedTx: txHash,
      });
      await tx
        .update(boostPools)
        .set({ spent: sql`${boostPools.spent} + ${a.usdcSpent.toString()}::numeric` })
        .where(and(eq(boostPools.chainId, chainId), eq(boostPools.poolId, poolId)));
      return [];
    }

    case 'BoostVested':
    case 'BoostForfeited': {
      const a = log.args;
      await tx
        .update(boostGrants)
        .set({
          status: log.eventName === 'BoostVested' ? 'vested' : 'forfeited',
          settledTx: txHash,
          settledAt: blockTime,
        })
        .where(grantKey(a.poolId, a.squadId, a.member));
      return [];
    }

    case 'BoostRedistributed': {
      const a = log.args;
      await tx
        .update(boostGrants)
        .set({ stockAmount: sql`${boostGrants.stockAmount} + ${a.stockAmount.toString()}::numeric` })
        .where(grantKey(a.poolId, a.squadId, a.member));
      return [];
    }

    case 'PoolWithdrawn': {
      const a = log.args;
      await tx
        .update(boostPools)
        .set({ withdrawn: sql`${boostPools.withdrawn} + ${a.amount.toString()}::numeric` })
        .where(and(eq(boostPools.chainId, chainId), eq(boostPools.poolId, a.poolId.toString())));
      return [];
    }

    // ---- Allowance (sponsored squads)

    case 'GrantOpened': {
      const a = log.args;
      const grantId = a.grantId.toString();
      await tx
        .insert(allowances)
        .values({
          chainId,
          grantId,
          sponsor: lower(a.sponsor),
          member: lower(a.member),
          balance: a.deposit.toString(),
          weeklyCap: a.weeklyCap.toString(),
          perBuyCap: a.perBuyCap.toString(),
          allowAll: a.allowAll,
          weekStart: blockTime,
          spentThisWeek: '0',
          createdTx: txHash,
          createdAt: blockTime,
          updatedAt: blockTime,
        })
        .onConflictDoNothing();
      if (a.deposit === 0n) return [];
      return [
        {
          key: `allowance:${grantId}:opened`,
          addresses: [lower(a.member)],
          message: {
            title: 'You have been funded',
            body: `${await handleOf(tx, a.sponsor)} funded you ${usd(a.deposit)} to invest.`,
            data: { kind: 'allowance_opened', grantId },
          },
        },
      ];
    }

    case 'GrantToppedUp': {
      const a = log.args;
      await tx
        .update(allowances)
        .set({ balance: sql`${allowances.balance} + ${a.amount.toString()}::numeric`, updatedAt: blockTime })
        .where(allowanceKey(a.grantId));
      return [];
    }

    case 'RulesSet': {
      const a = log.args;
      await tx
        .update(allowances)
        .set({
          weeklyCap: a.weeklyCap.toString(),
          perBuyCap: a.perBuyCap.toString(),
          allowAll: a.allowAll,
          updatedAt: blockTime,
        })
        .where(allowanceKey(a.grantId));
      return [];
    }

    case 'StockAllowed': {
      const a = log.args;
      await tx
        .insert(allowanceStocks)
        .values({ chainId, grantId: a.grantId.toString(), stock: lower(a.stock), allowed: a.allowed })
        .onConflictDoUpdate({
          target: [allowanceStocks.chainId, allowanceStocks.grantId, allowanceStocks.stock],
          set: { allowed: a.allowed },
        });
      return [];
    }

    case 'Bought': {
      const a = log.args;
      const grantId = a.grantId.toString();
      const direct = a.requestId === 0n;
      await tx.insert(allowanceBuys).values({
        chainId,
        tx: txHash,
        logIndex: log.logIndex,
        grantId,
        member: lower(a.member),
        stock: lower(a.stock),
        usdcIn: a.usdcIn.toString(),
        stockOut: a.stockOut.toString(),
        requestId: direct ? null : a.requestId.toString(),
        at: blockTime,
      });
      // Worked out in SQL, in exact numeric, against the row as it is now (no read-modify-write in JS).
      // Only a direct buy counts against the week. The contract resets its window before checking the
      // caps; that reset is not an event, so it is worked out again here from the block time.
      const usdcIn = a.usdcIn.toString();
      const rolled = sql`${blockTime.toISOString()}::timestamptz >= ${allowances.weekStart} + interval '7 days'`;
      const week = !direct
        ? {}
        : {
            spentThisWeek: sql`case when ${rolled} then ${usdcIn}::numeric else ${allowances.spentThisWeek} + ${usdcIn}::numeric end`,
            weekStart: sql`case when ${rolled} then ${blockTime.toISOString()}::timestamptz else ${allowances.weekStart} end`,
          };
      await tx
        .update(allowances)
        .set({ balance: sql`greatest(${allowances.balance} - ${usdcIn}::numeric, 0)`, ...week, updatedAt: blockTime })
        .where(allowanceKey(a.grantId));
      return [];
    }

    case 'Requested': {
      const a = log.args;
      const requestId = a.requestId.toString();
      const grantId = a.grantId.toString();
      await tx
        .insert(allowanceRequests)
        .values({
          chainId,
          requestId,
          grantId,
          member: lower(a.member),
          stock: lower(a.stock),
          amount: a.amount.toString(),
          createdTx: txHash,
          createdAt: blockTime,
        })
        .onConflictDoNothing();
      const grant = await tx.query.allowances.findFirst({ where: allowanceKey(a.grantId) });
      if (!grant) return [];
      return [
        {
          key: `allowance:request:${requestId}`,
          addresses: [grant.sponsor],
          message: {
            title: 'Approval needed',
            body: `${await handleOf(tx, a.member)} wants ${usd(a.amount)} of ${await symbolOf(tx, a.stock)}.`,
            data: { kind: 'allowance_request', requestId, grantId },
          },
        },
      ];
    }

    case 'RequestResolved': {
      const a = log.args;
      const requestId = a.requestId.toString();
      const grantId = a.grantId.toString();
      const status = ({ 1: 'approved', 2: 'declined', 3: 'cancelled' } as const)[a.status as 1 | 2 | 3];
      if (!status) return [];
      const [request] = await tx
        .update(allowanceRequests)
        .set({ status, resolvedTx: txHash, resolvedAt: blockTime })
        .where(and(eq(allowanceRequests.chainId, chainId), eq(allowanceRequests.requestId, requestId)))
        .returning();
      // The member cancelled it themselves; nothing to tell them.
      if (!request || status === 'cancelled') return [];
      const grant = await tx.query.allowances.findFirst({ where: allowanceKey(a.grantId) });
      const sponsor = grant ? await handleOf(tx, grant.sponsor as Address) : 'Your sponsor';
      const what = `your ${usd(BigInt(request.amount))} ${await symbolOf(tx, request.stock as Address)} buy`;
      return [
        {
          key: `allowance:request:${requestId}:${status}`,
          addresses: [request.member],
          message: {
            title: status === 'approved' ? 'Approved' : 'Declined',
            body:
              status === 'approved'
                ? `${sponsor} approved ${what}. The shares are in your wallet.`
                : `${sponsor} declined ${what}.`,
            data: { kind: 'allowance_resolved', requestId, grantId, status },
          },
        },
      ];
    }

    case 'GrantWithdrawn': {
      const a = log.args;
      await tx
        .update(allowances)
        .set({ balance: sql`greatest(${allowances.balance} - ${a.amount.toString()}::numeric, 0)`, updatedAt: blockTime })
        .where(allowanceKey(a.grantId));
      return [];
    }

    case 'GrantClosed': {
      const grantId = log.args.grantId.toString();
      // close() returns the whole balance and cancels what is pending. Mirrored here in case the contract
      // does not also emit GrantWithdrawn / RequestResolved for each; when it does, these are no-ops.
      await tx
        .update(allowances)
        .set({ closed: true, balance: '0', updatedAt: blockTime })
        .where(allowanceKey(log.args.grantId));
      await tx
        .update(allowanceRequests)
        .set({ status: 'cancelled', resolvedTx: txHash, resolvedAt: blockTime })
        .where(
          and(
            eq(allowanceRequests.chainId, chainId),
            eq(allowanceRequests.grantId, grantId),
            eq(allowanceRequests.status, 'pending'),
          ),
        );
      return [];
    }

    case 'PausedSet':
      return [];
  }
}

function allowanceKey(grantId: bigint) {
  return and(eq(allowances.chainId, chainId), eq(allowances.grantId, grantId.toString()));
}

/** "@handle" when the wallet has a Stokd profile, else a short address. */
async function handleOf(tx: Tx, who: Address) {
  const a = lower(who);
  const user = await tx.query.users.findFirst({ columns: { handle: true }, where: eq(users.address, a) });
  return user?.handle ? `@${user.handle}` : `${a.slice(0, 6)}…${a.slice(-4)}`;
}

async function symbolOf(tx: Tx, stock: Address) {
  const row = await tx.query.stocks.findFirst({
    columns: { symbol: true },
    where: and(eq(stocks.chainId, MARKET_CHAIN_ID), eq(stocks.address, lower(stock))),
  });
  return row?.symbol ?? 'this stock';
}

/** USDC base units as "$25" or "$12.50". */
function usd(amount: bigint) {
  const cents = amount / 10_000n;
  const whole = cents / 100n;
  const frac = cents % 100n;
  return frac === 0n ? `$${whole}` : `$${whole}.${frac.toString().padStart(2, '0')}`;
}

function grantKey(poolId: bigint, squadId: bigint, member: Address) {
  return and(
    eq(boostGrants.chainId, chainId),
    eq(boostGrants.poolId, poolId.toString()),
    eq(boostGrants.squadId, squadId.toString()),
    eq(boostGrants.member, lower(member)),
  );
}

async function squadAddresses(tx: Tx, squadId: string, creator: string) {
  const rows = await tx
    .select({ member: seats.member })
    .from(seats)
    .where(and(eq(seats.chainId, chainId), eq(seats.squadId, squadId)));
  return [...new Set([creator, ...rows.map((r) => r.member)])];
}

/** Pushes that failed for a transient reason are retried from the outbox, at most this often. */
const RETRY_EVERY_MS = 30_000;
let lastRetry = 0;

async function sendPushes(pushes: Push[], log: Logger) {
  if (Date.now() - lastRetry >= RETRY_EVERY_MS) {
    lastRetry = Date.now();
    try {
      const retried = await retryPushes();
      if (retried > 0) log.info({ retried }, 'retried pushes');
    } catch (err) {
      log.warn({ err }, 'push retry pass failed');
    }
  }
  for (const push of pushes) {
    let userIds: string[];
    try {
      const users = await db.query.users.findMany({
        columns: { id: true },
        where: (u, { inArray }) => inArray(u.address, push.addresses),
      });
      userIds = users.map((u) => u.id);
    } catch (err) {
      log.warn({ err, key: push.key }, 'push recipients lookup failed');
      continue;
    }
    try {
      // Sends first and marks delivered after; a failed send is queued for retryPushes, not lost.
      await notifyUsers(push.key, userIds, push.message);
    } catch (err) {
      log.warn({ err, key: push.key }, 'push failed');
    }
    if (push.email) {
      try {
        await emailSquad(push.email.kind, chainId, push.email.squadId, userIds);
      } catch (err) {
        log.warn({ err, key: push.key }, 'email failed');
      }
    }
  }
}

/** Postgres error classes that mean "try again", not "this event is bad": connection, resources, conflicts, cancel. */
function isTransient(err: unknown): boolean {
  for (let e = err as { code?: unknown; cause?: unknown } | undefined, i = 0; e && i < 4; e = e.cause as typeof e, i++) {
    const code = typeof e.code === 'string' ? e.code : '';
    // 55P03 is lock_timeout: someone else held the row; try again, the event itself is fine.
    if (/^(08|53|57|58|40)/.test(code) || code === '55P03' || code === 'ECONNRESET' || code === 'ETIMEDOUT' || code === 'CONNECTION_CLOSED') return true;
  }
  return false;
}

/** Runs `fn` over `items` with at most `limit` in flight. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const lane = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
  return out;
}

/** The RPC refused the range as too wide or too many results. */
const rangeTooBig = (err: unknown) => /range|too many|limit|exceed|10000|block range|response size/i.test(String((err as Error)?.message ?? err));

async function readCursor(): Promise<bigint> {
  const row = await db.query.indexerCursors.findFirst({ where: eq(schema.indexerCursors.name, CURSOR) });
  if (row && row.chainId !== chainId) {
    throw new Error(`Cursor ${CURSOR} belongs to chain ${row.chainId}; this database is not for chain ${chainId}`);
  }
  return row ? row.lastBlock : env.INDEXER_START_BLOCK - 1n;
}

/** Indexes one batch. Returns true when it caught up with the head. */
async function step(contracts: Address[], log: Logger): Promise<boolean> {
  const cursor = await readCursor();
  const from = cursor + 1n;
  const head = (await publicClient.getBlockNumber()) - env.INDEXER_CONFIRMATIONS;
  if (from > head) return true;
  const to = from + range - 1n < head ? from + range - 1n : head;

  let logs: IndexedLog[];
  try {
    logs = await fetchLogs(contracts, from, to);
  } catch (err) {
    if (rangeTooBig(err) && range > MIN_RANGE) {
      range = range / 2n > MIN_RANGE ? range / 2n : MIN_RANGE;
      log.warn({ from, to, range }, 'RPC refused the log range; narrowing');
      return false;
    }
    throw err;
  }
  // Removed logs only show up on a reorg while we were reading: drop the batch and read it again.
  if (logs.some((l) => l.removed)) throw new Error(`reorg while reading ${from}-${to}: removed logs`);

  const blockNumbers = [...new Set(logs.map((l) => l.blockNumber))];
  const blocks = await mapLimit(blockNumbers, BLOCK_CONCURRENCY, (n) => publicClient.getBlock({ blockNumber: n }));
  const blockByNumber = new Map(blocks.map((b) => [b.number, b]));
  // Every log must sit in the block the chain has now at that height; if not, the chain moved under us.
  for (const l of logs) {
    if (blockByNumber.get(l.blockNumber)?.hash !== l.blockHash) {
      throw new Error(`reorg at block ${l.blockNumber}: log block hash no longer canonical`);
    }
  }
  const blockTimes = new Map(blocks.map((b) => [b.number, ts(b.timestamp)]));

  const result = await db.transaction(async (tx) => {
    // One indexer at a time, across every worker replica; held until this transaction ends.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${CURSOR}))`);
    const [current] = await tx
      .select({ lastBlock: schema.indexerCursors.lastBlock })
      .from(schema.indexerCursors)
      .where(eq(schema.indexerCursors.name, CURSOR));
    // Another worker moved the cursor while we were reading the chain: start over from where it is.
    if ((current?.lastBlock ?? env.INDEXER_START_BLOCK - 1n) !== cursor) return null;

    const out: Push[] = [];
    let dead = 0;
    for (const l of logs) {
      const blockTime = blockTimes.get(l.blockNumber)!;
      const event = {
        chainId,
        blockNumber: l.blockNumber,
        blockTime,
        txHash: l.transactionHash,
        logIndex: l.logIndex,
        contract: lower(l.address),
        eventName: l.eventName as string,
        args: toJson(l.args as Record<string, unknown>),
      };
      try {
        // Savepoint per log: a handler that throws undoes only its own writes.
        const pushes = await tx.transaction(async (sp) => {
          const inserted = await sp
            .insert(schema.chainEvents)
            .values(event)
            .onConflictDoNothing()
            .returning({ txHash: schema.chainEvents.txHash });
          return inserted.length > 0 ? await apply(sp, l, blockTime) : [];
        });
        out.push(...pushes);
      } catch (err) {
        if (isTransient(err)) throw err; // the whole batch is retried
        dead++;
        const reason = err instanceof Error ? err.message.slice(0, 500) : String(err).slice(0, 500);
        log.error(
          { err, block: l.blockNumber, tx: l.transactionHash, logIndex: l.logIndex, event: l.eventName },
          'poison event: dead-lettered and skipped',
        );
        // The dead-letter record: same key, so it is never retried by accident; the raw args are kept for a replay.
        await tx
          .insert(schema.chainEvents)
          .values({ ...event, eventName: `dead:${l.eventName}`, args: { ...event.args, _error: reason, _deadAt: new Date().toISOString() } })
          .onConflictDoNothing();
      }
    }
    await tx
      .insert(schema.indexerCursors)
      .values({ name: CURSOR, chainId, lastBlock: to })
      .onConflictDoUpdate({ target: schema.indexerCursors.name, set: { lastBlock: to, updatedAt: new Date() } });
    return { pushes: out, dead };
  });
  if (!result) return false;

  // Adapt the window: shrink after a heavy batch, grow back slowly while it's light.
  if (logs.length > MAX_LOGS_PER_BATCH && range > MIN_RANGE) range = range / 2n > MIN_RANGE ? range / 2n : MIN_RANGE;
  else if (range < MAX_RANGE) range = range * 2n < MAX_RANGE ? range * 2n : MAX_RANGE;

  if (logs.length > 0) {
    log.info({ from, to, logs: logs.length, dead: result.dead }, 'indexed');
    // Squads, the stock list's activity counts and member rankings just changed, for every API instance.
    await forget('squads:', 'stocks:list', 'users:recommended:', 'allowances:');
  }
  // Sent before the next batch is read: notification delivery paces the indexer instead of piling up.
  await sendPushes(result.pushes, log);
  return to === head;
}

export async function runIndexer(log: Logger, signal: AbortSignal) {
  const contracts = [env.SQUAD_ADDRESS, env.BOOST_ADDRESS, env.ALLOWANCE_ADDRESS].filter((a): a is Address => Boolean(a));
  if (contracts.length === 0) {
    log.warn('SQUAD_ADDRESS / BOOST_ADDRESS / ALLOWANCE_ADDRESS not set; indexer is idle until the contracts are deployed');
    return;
  }
  log.info({ chainId, contracts, from: (await readCursor()) + 1n }, 'indexer starting');

  // The abort signal is only checked between batches: a batch in flight always finishes (commit or
  // rollback) before the worker shuts down.
  let failures = 0;
  while (!signal.aborted) {
    try {
      const caughtUp = await step(contracts, log);
      failures = 0;
      if (caughtUp) await sleep(IDLE_MS, signal);
    } catch (err) {
      failures++;
      // Exponential backoff with jitter, capped at a minute, so a down RPC or database isn't hammered.
      const wait = Math.round(Math.min(60_000, 2_000 * 2 ** Math.min(failures - 1, 5)) * (0.5 + Math.random() / 2));
      log.error({ err, failures, retryInMs: wait }, 'indexer step failed; retrying');
      await sleep(wait, signal);
    }
  }
  log.info('indexer stopped');
}

function sleep(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => (clearTimeout(t), resolve()), { once: true });
  });
}
