/**
 * Polls Squad and Boost logs into Postgres.
 *
 * Each batch runs in one transaction: raw logs go into `chain_events` (idempotent on
 * tx hash + log index), each newly seen log updates the read model, and the cursor
 * advances. A crash mid-batch rolls back cleanly and the batch is retried.
 *
 * Reorgs: Base has a single sequencer and reorgs past a couple of blocks are not
 * expected, so we simply trail the head by INDEXER_CONFIRMATIONS blocks.
 */
import { and, eq, sql } from 'drizzle-orm';
import type { Logger } from 'pino';
import { parseEventLogs, type Address } from 'viem';

import { forget } from '../cache.js';
import { boostAbi, squadAbi } from '../chain/abi.js';
import { publicClient } from '../chain/client.js';
import { db, schema, type Tx } from '../db/client.js';
import { env } from '../env.js';
import { emailSquad, type SquadMailKind } from '../email/squadMail.js';
import { notifyUsers, type PushMessage } from '../push/expo.js';

const CURSOR = 'stokd-core';
const MAX_RANGE = 200n; // blocks per getLogs call; the public Base Sepolia RPC rejects anything wider
const IDLE_MS = 2_000; // Base produces a block every 2s

const abi = [...squadAbi, ...boostAbi];

async function fetchLogs(contracts: Address[], fromBlock: bigint, toBlock: bigint) {
  const raw = await publicClient.getLogs({ address: contracts, fromBlock, toBlock });
  // Unknown events (e.g. Ownable, ERC20) are dropped; known ones come back typed by eventName.
  return parseEventLogs({ abi, logs: raw, strict: true });
}
type IndexedLog = Awaited<ReturnType<typeof fetchLogs>>[number];

type Push = { key: string; addresses: string[]; message: PushMessage; email?: { kind: SquadMailKind; squadId: string } };

const { squads, seats, boostPools, boostGrants } = schema;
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
  }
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

async function sendPushes(pushes: Push[], log: Logger) {
  for (const push of pushes) {
    try {
      const users = await db.query.users.findMany({
        columns: { id: true },
        where: (u, { inArray }) => inArray(u.address, push.addresses),
      });
      await notifyUsers(
        push.key,
        users.map((u) => u.id),
        push.message,
      );
    } catch (err) {
      log.warn({ err, key: push.key }, 'push failed');
    }
    if (push.email) {
      try {
        const users = await db.query.users.findMany({
          columns: { id: true },
          where: (u, { inArray }) => inArray(u.address, push.addresses),
        });
        await emailSquad(push.email.kind, chainId, push.email.squadId, users.map((u) => u.id));
      } catch (err) {
        log.warn({ err, key: push.key }, 'email failed');
      }
    }
  }
}

async function readCursor(): Promise<bigint> {
  const row = await db.query.indexerCursors.findFirst({ where: eq(schema.indexerCursors.name, CURSOR) });
  if (row && row.chainId !== chainId) {
    throw new Error(`Cursor ${CURSOR} belongs to chain ${row.chainId}; this database is not for chain ${chainId}`);
  }
  return row ? row.lastBlock : env.INDEXER_START_BLOCK - 1n;
}

/** Indexes one batch. Returns true when it caught up with the head. */
async function step(contracts: Address[], log: Logger): Promise<boolean> {
  const from = (await readCursor()) + 1n;
  const head = (await publicClient.getBlockNumber()) - env.INDEXER_CONFIRMATIONS;
  if (from > head) return true;
  const to = from + MAX_RANGE - 1n < head ? from + MAX_RANGE - 1n : head;

  const logs = await fetchLogs(contracts, from, to);

  const blockNumbers = [...new Set(logs.map((l) => l.blockNumber))];
  const blocks = await Promise.all(blockNumbers.map((n) => publicClient.getBlock({ blockNumber: n })));
  const blockTimes = new Map(blocks.map((b) => [b.number, ts(b.timestamp)]));

  const pushes = await db.transaction(async (tx) => {
    const out: Push[] = [];
    for (const l of logs) {
      const blockTime = blockTimes.get(l.blockNumber)!;
      const inserted = await tx
        .insert(schema.chainEvents)
        .values({
          chainId,
          blockNumber: l.blockNumber,
          blockTime,
          txHash: l.transactionHash,
          logIndex: l.logIndex,
          contract: lower(l.address),
          eventName: l.eventName,
          args: toJson(l.args as Record<string, unknown>),
        })
        .onConflictDoNothing()
        .returning({ txHash: schema.chainEvents.txHash });
      if (inserted.length > 0) out.push(...(await apply(tx, l, blockTime)));
    }
    await tx
      .insert(schema.indexerCursors)
      .values({ name: CURSOR, chainId, lastBlock: to })
      .onConflictDoUpdate({ target: schema.indexerCursors.name, set: { lastBlock: to, updatedAt: new Date() } });
    return out;
  });

  if (logs.length > 0) {
    log.info({ from, to, logs: logs.length }, 'indexed');
    // Squads, the stock list's activity counts and member rankings just changed, for every API instance.
    await forget('squads:', 'stocks:list', 'users:recommended:');
  }
  await sendPushes(pushes, log);
  return to === head;
}

export async function runIndexer(log: Logger, signal: AbortSignal) {
  const contracts = [env.SQUAD_ADDRESS, env.BOOST_ADDRESS].filter((a): a is Address => Boolean(a));
  if (contracts.length === 0) {
    log.warn('SQUAD_ADDRESS / BOOST_ADDRESS not set; indexer is idle until the contracts are deployed');
    return;
  }
  log.info({ chainId, contracts, from: (await readCursor()) + 1n }, 'indexer starting');

  while (!signal.aborted) {
    try {
      const caughtUp = await step(contracts, log);
      if (caughtUp) await sleep(IDLE_MS, signal);
    } catch (err) {
      log.error({ err }, 'indexer step failed; retrying');
      await sleep(5_000, signal);
    }
  }
}

function sleep(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => (clearTimeout(t), resolve()), { once: true });
  });
}
