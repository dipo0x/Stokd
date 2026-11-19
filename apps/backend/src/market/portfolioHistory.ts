/**
 * Portfolio history: snapshots of what someone's holdings were worth, taken by the worker every
 * half hour and whenever their portfolio is opened. Value is shares times the live Chainlink price,
 * the same number the portfolio screen shows; a snapshot is skipped if any holding has no price.
 */
import { and, desc, eq, gte, sql } from 'drizzle-orm';
import type { Address } from 'viem';

import { readNav } from '../chain/nav.js';
import { db, schema } from '../db/client.js';
import { env } from '../env.js';

const MIN_GAP_MS = 10 * 60_000;

/** Holdings, invested and (when every holding is priced) current value, in USDC base units. */
export async function portfolioNow(member: string) {
  const held = await db
    .select({
      decimals: schema.stocks.decimals,
      priceFeed: schema.stocks.priceFeed,
      shares: sql<string>`coalesce(sum(${schema.seats.shares}), 0)::text`,
      invested: sql<string>`coalesce(sum(${schema.seats.amount}), 0)::text`,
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
    .where(
      and(
        eq(schema.seats.chainId, env.SQUAD_CHAIN_ID),
        eq(schema.seats.member, member),
        eq(schema.seats.refunded, false),
        eq(schema.squads.status, 'filled'),
      ),
    )
    .groupBy(schema.squads.stock, schema.stocks.decimals, schema.stocks.priceFeed);

  if (held.length === 0) return null;
  const invested = held.reduce((sum, h) => sum + BigInt(h.invested), 0n);
  // All in bigint USDC base units: shares (token decimals) x NAV (feed decimals) -> 6 decimals. Floats lose
  // precision past 2^53, which 18-decimal share balances pass at once.
  let value = 0n;
  for (const h of held) {
    const nav = h.priceFeed ? await readNav(h.priceFeed as Address) : null;
    if (!nav || h.decimals === null) return { invested, value: null };
    const [answer, navDecimals] =
      nav.answer !== undefined && nav.decimals !== undefined
        ? [BigInt(nav.answer), nav.decimals]
        : // An entry cached before `answer` existed: rebuild it from the dollar value at 8 places.
          [BigInt(Math.round(nav.value * 1e8)), 8];
    value += (BigInt(h.shares) * answer * 10n ** 6n) / 10n ** BigInt(h.decimals + navDecimals);
  }
  return { invested, value };
}

/** Writes a point unless one was written in the last few minutes. */
export async function recordSnapshot(userId: string, value: bigint, invested: bigint) {
  const [last] = await db
    .select({ at: schema.portfolioSnapshots.at })
    .from(schema.portfolioSnapshots)
    .where(eq(schema.portfolioSnapshots.userId, userId))
    .orderBy(desc(schema.portfolioSnapshots.at))
    .limit(1);
  if (last && Date.now() - last.at.getTime() < MIN_GAP_MS) return;
  await db
    .insert(schema.portfolioSnapshots)
    .values({ userId, value: value.toString(), invested: invested.toString() })
    .onConflictDoNothing();
}

/** Snapshots everyone who holds anything. Run by the worker. */
export async function snapshotAll(log: { error: (o: object, m: string) => void }) {
  const people = await db
    .selectDistinct({ id: schema.users.id, address: schema.users.address })
    .from(schema.seats)
    .innerJoin(schema.users, eq(schema.users.address, schema.seats.member))
    .where(and(eq(schema.seats.chainId, env.SQUAD_CHAIN_ID), eq(schema.seats.refunded, false)));
  for (const u of people) {
    try {
      const now = await portfolioNow(u.address);
      if (now?.value != null) await recordSnapshot(u.id, now.value, now.invested);
    } catch (err) {
      log.error({ err, user: u.id }, 'portfolio snapshot failed');
    }
  }
}

export const RANGES = { '24h': 86_400_000, '7d': 7 * 86_400_000, '30d': 30 * 86_400_000, all: null } as const;

export async function historyFor(userId: string, range: keyof typeof RANGES) {
  const span = RANGES[range];
  const rows = await db
    .select({ at: schema.portfolioSnapshots.at, value: schema.portfolioSnapshots.value, invested: schema.portfolioSnapshots.invested })
    .from(schema.portfolioSnapshots)
    .where(
      span === null
        ? eq(schema.portfolioSnapshots.userId, userId)
        : and(eq(schema.portfolioSnapshots.userId, userId), gte(schema.portfolioSnapshots.at, new Date(Date.now() - span))),
    )
    // Newest 2000 (not oldest), then back into time order for the chart.
    .orderBy(desc(schema.portfolioSnapshots.at))
    .limit(2000);
  rows.reverse();
  return rows.map((r) => ({ t: r.at.getTime(), value: Number(r.value) / 1e6, invested: Number(r.invested) / 1e6 }));
}
