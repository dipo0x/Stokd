/**
 * Social and personal parts of the stock page, all real:
 *
 *   watching now   Open stock pages ping while they are on screen; the count is whoever pinged lately.
 *   holders        Stokd members whose wallet holds the token right now (onchain balanceOf, not a ledger).
 *   price alerts   "Tell me when it reaches $X", checked every minute against the Chainlink NAV.
 */
import { and, desc, eq, gt, isNotNull, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { erc20Abi, type Address } from 'viem';
import { z } from 'zod';

import { requireAuth } from '../auth/session.js';
import { shared } from '../cache.js';
import { marketClient } from '../chain/market.js';
import { readNav } from '../chain/nav.js';
import { db, schema } from '../db/client.js';
import { env } from '../env.js';
import { addressParam, HttpError, parse } from '../http.js';
import { count, leave, ping } from '../market/presence.js';
import { MARKET_CHAIN_ID } from '../market/sync.js';
import { buildStockList, STOCKS_KEY, STOCKS_TTL } from './squads.js';

const { users, stocks, priceAlerts, boostPools, seats, squads } = schema;

async function stockRow(address: string) {
  const row = await db.query.stocks.findFirst({
    where: and(eq(stocks.chainId, MARKET_CHAIN_ID), eq(stocks.address, address.toLowerCase())),
  });
  if (!row) throw new HttpError(404, 'not_found', 'No such stock');
  return row;
}

async function meId(address: string) {
  const me = await db.query.users.findFirst({ columns: { id: true }, where: eq(users.address, address) });
  if (!me) throw new HttpError(403, 'no_profile', 'Finish your profile first');
  return me.id;
}

const MAX_OPEN_ALERTS = 30;

export async function stockExtraRoutes(app: FastifyInstance) {
  // ------------------------------------------------------------ watching now
  app.post('/v1/stocks/:address/presence', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
    const { address } = parse(z.object({ address: addressParam }), req.params);
    const { viewer, leaving } = parse(
      z.object({ viewer: z.string().min(8).max(64), leaving: z.boolean().optional() }),
      req.body,
    );
    const key = address.toLowerCase();
    // Only listed stocks: the counts live in memory, and made-up addresses would otherwise pile up there.
    const { stocks: listed } = await shared(STOCKS_KEY, STOCKS_TTL, buildStockList);
    if (!listed.some((s) => s.address.toLowerCase() === key)) throw new HttpError(404, 'not_found', 'No such stock');
    if (leaving) {
      leave(key, viewer);
      return { watching: count(key) };
    }
    return { watching: ping(key, viewer) };
  });

  // ------------------------------------------------------------ holders
  app.get('/v1/stocks/:address/holders', async (req) => {
    const { address } = parse(z.object({ address: addressParam }), req.params);
    return shared(`stock:holders:${address.toLowerCase()}`, 60, async () => {
      const row = await stockRow(address);
      // Candidates are Stokd members who took a seat in a squad for this stock (not 500 arbitrary users);
      // the on-chain balance below still decides who actually holds it now.
      const members = await db
        .selectDistinct({ address: users.address, handle: users.handle, avatar: users.avatar })
        .from(seats)
        .innerJoin(squads, and(eq(squads.chainId, seats.chainId), eq(squads.squadId, seats.squadId)))
        .innerJoin(users, eq(users.address, seats.member))
        .where(
          and(
            eq(seats.chainId, env.SQUAD_CHAIN_ID),
            eq(squads.stock, row.address),
            eq(seats.refunded, false),
            isNotNull(users.handle),
            // Named with what they hold, so only people whose portfolio is public.
            eq(users.portfolioPublic, true),
          ),
        )
        .limit(500);
      if (members.length === 0) return { holders: [], count: 0 };

      const balances = await marketClient.multicall({
        allowFailure: true,
        contracts: members.map((m) => ({
          address: row.address as Address,
          abi: erc20Abi,
          functionName: 'balanceOf' as const,
          args: [m.address as Address] as const,
        })),
      });
      const nav = row.priceFeed ? await readNav(row.priceFeed as Address).catch(() => null) : null;

      const holders = members
        .map((m, i) => {
          const r = balances[i];
          const raw = r?.status === 'success' ? (r.result as bigint) : 0n;
          const tokens = Number(raw) / 10 ** row.decimals;
          return { address: m.address, handle: m.handle, avatar: m.avatar, tokens, value: nav ? tokens * nav.value : null };
        })
        .filter((h) => h.tokens > 0)
        .sort((a, b) => b.tokens - a.tokens)
        .slice(0, 50);
      return { holders, count: holders.length };
    });
  });

  // ------------------------------------------------------------ live boost pools
  // Pools a squad can claim right now: open window and USDC left. Read from the indexed chain data, so
  // until a sponsor funds a pool this is an empty list, never a placeholder.
  app.get('/v1/boosts', async (req) => {
    const { stock } = parse(z.object({ stock: addressParam.optional() }), req.query);
    const rows = await db
      .select({ pool: boostPools, symbol: stocks.symbol, name: stocks.name, icon: stocks.icon })
      .from(boostPools)
      .leftJoin(stocks, and(eq(stocks.chainId, MARKET_CHAIN_ID), eq(stocks.address, boostPools.stock)))
      .where(
        and(
          eq(boostPools.chainId, env.SQUAD_CHAIN_ID),
          gt(boostPools.endsAt, new Date()),
          gt(sql`${boostPools.deposited} - ${boostPools.spent} - ${boostPools.withdrawn}`, sql`0`),
          ...(stock ? [eq(boostPools.stock, stock.toLowerCase())] : []),
        ),
      )
      .orderBy(desc(boostPools.rateBps))
      .limit(50);
    return {
      pools: rows.map(({ pool, symbol, name, icon }) => ({
        poolId: pool.poolId,
        stock: { address: pool.stock, symbol, name, icon },
        sponsor: pool.sponsor,
        rateBps: pool.rateBps,
        capPerBuyer: pool.capPerBuyer,
        gate: pool.gate,
        endsAt: pool.endsAt,
        remaining: (BigInt(pool.deposited) - BigInt(pool.spent) - BigInt(pool.withdrawn)).toString(),
        vestDays: 7,
      })),
    };
  });

  // ------------------------------------------------------------ alerts
  app.get('/v1/alerts', { preHandler: requireAuth }, async (req) => {
    const { stock } = parse(z.object({ stock: addressParam.optional() }), req.query);
    const userId = await meId(req.address);
    const rows = await db
      .select()
      .from(priceAlerts)
      .where(and(eq(priceAlerts.userId, userId), ...(stock ? [eq(priceAlerts.stock, stock.toLowerCase())] : [])))
      .orderBy(desc(priceAlerts.createdAt))
      .limit(100);
    return rows.map((a) => ({
      id: a.id,
      stock: a.stock,
      direction: a.direction,
      target: a.target,
      createdAt: a.createdAt,
      triggeredAt: a.triggeredAt,
      triggeredPrice: a.triggeredPrice,
    }));
  });

  app.post('/v1/alerts', { preHandler: requireAuth }, async (req, reply) => {
    const body = parse(
      z.object({
        stock: addressParam,
        direction: z.enum(['above', 'below']),
        target: z.number().positive().max(1_000_000),
      }),
      req.body,
    );
    const userId = await meId(req.address);
    const row = await stockRow(body.stock);
    if (!row.priceFeed) throw new HttpError(400, 'no_feed', 'This stock has no live price to alert on yet');

    // Count and insert under one per-(person, stock) lock, so parallel requests can't all pass the cap.
    const created = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`alerts:${userId}:${row.address}`}, 0))`);
      const [open] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(priceAlerts)
        .where(and(eq(priceAlerts.userId, userId), eq(priceAlerts.stock, row.address)));
      if ((open?.n ?? 0) >= MAX_OPEN_ALERTS) throw new HttpError(400, 'too_many', 'Delete an alert before adding another');
      const [inserted] = await tx
        .insert(priceAlerts)
        .values({ userId, stock: row.address, direction: body.direction, target: body.target })
        .returning();
      return inserted;
    });
    return reply.code(201).send({
      id: created!.id,
      stock: created!.stock,
      direction: created!.direction,
      target: created!.target,
      createdAt: created!.createdAt,
      triggeredAt: null,
      triggeredPrice: null,
    });
  });

  app.delete('/v1/alerts/:id', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    const userId = await meId(req.address);
    await db.delete(priceAlerts).where(and(eq(priceAlerts.id, id), eq(priceAlerts.userId, userId)));
    return reply.code(204).send();
  });
}
