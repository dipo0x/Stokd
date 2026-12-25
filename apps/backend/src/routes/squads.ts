/**
 * Read side of the indexed chain data: squad feeds, squad detail, boost vault,
 * sponsor console numbers and the marketing site's live counter.
 */
import { and, asc, desc, eq, inArray, lt, or, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Address } from 'viem';
import { z } from 'zod';

import { MARKET_CHAIN_ID } from '../market/sync.js';
import { publicClient } from '../chain/client.js';
import { parseAbi } from 'viem';

import { shared } from '../cache.js';
import { baseRoute, baseRoutes } from '../market/routable.js';
import { listPrices } from '../market/prices.js';
import { equivalents, pickEquivalent, type Equivalent } from '../equivalents/index.js';
import { db, schema } from '../db/client.js';
import { requireAuth } from '../auth/session.js';
import { signFill } from '../chain/quotes.js';
import { signedFloor, SIGNED_MAX_SLIPPAGE_BPS } from '../market/signedFloor.js';
import { assertBuyingOpen } from '../market/session.js';
import { buildSwap } from '../market/swap.js';
import { env } from '../env.js';
import { assertCanTrade } from '../geo/eligibility.js';
import { HttpError, addressParam, cursorParam, decodeCursor, encodeCursor, isoTime, limitParam, pageLimit, parse, uintDigits, uintString } from '../http.js';
import { squadCode, squadParam } from '../squadCode.js';
import { agentSpender } from './agents.js';
import { toPublicUser } from './users.js';

const { squads, seats, stocks, users, boostPools, boostGrants } = schema;
const chainId = env.SQUAD_CHAIN_ID;

const listQuery = z.object({
  status: z.enum(['open', 'filled', 'refunded']).optional(),
  stock: addressParam.optional(),
  member: addressParam.optional(),
  creator: addressParam.optional(),
  /**
   * Pagination: pass the previous page's `nextCursor`, `<ISO time>|<squad id>`. A bare ISO time (the old
   * cursor) still works.
   */
  before: z
    .string()
    .max(80)
    .regex(/^[0-9TZ:.+-]{10,40}(\|\d{1,78})?$/, 'must be a nextCursor')
    .transform((v, ctx) => {
      const [ts, id] = v.split('|');
      const at = new Date(ts!);
      if (Number.isNaN(at.getTime())) {
        ctx.addIssue({ code: 'custom', message: 'must be a nextCursor' });
        return z.NEVER;
      }
      return { at, id: id ?? null };
    })
    .optional(),
  limit: limitParam,
});

type SquadRow = typeof squads.$inferSelect;
type StockRow = typeof stocks.$inferSelect | null;

function toSquad(s: SquadRow, stock: StockRow) {
  return {
    id: s.squadId,
    /** Short, shareable stand-in for `id` in links. Every squad route accepts it. */
    code: squadCode(s.squadId),
    creator: s.creator,
    stock: stock
      ? { address: stock.address, symbol: stock.symbol, name: stock.name, decimals: stock.decimals }
      : { address: s.stock, symbol: null, name: null, decimals: null },
    seats: s.seats,
    seatsTaken: s.seatsTaken,
    seatsLeft: s.seats - s.seatsTaken,
    seatPrice: s.seatPrice,
    deadline: s.deadline,
    gate: s.gate,
    status: s.status,
    usdcIn: s.usdcIn,
    stockOut: s.stockOut,
    createdAt: s.createdAt,
    filledAt: s.filledAt,
    filledTx: s.filledTx,
  };
}

export const STOCKS_KEY = 'stocks:list';
export const STOCKS_TTL = 30;

/** The stock list with prices and squad activity. Costly (a NAV read per stock), so it is cached and kept warm. */
export async function buildStockList() {
      const rows = await db
        .select()
        .from(stocks)
        // Tokenized stocks and their prices live on Base mainnet, whichever chain the squads run on.
        .where(and(eq(stocks.chainId, MARKET_CHAIN_ID), eq(stocks.active, true)))
        .orderBy(asc(stocks.symbol));

      const activity = await db
        .select({
          stock: squads.stock,
          openSquads: sql<number>`count(*) filter (where ${squads.status} = 'open')::int`,
          stacked: sql<string>`coalesce(sum(${squads.seatPrice} * ${squads.seatsTaken}) filter (where ${squads.status} = 'open'), 0)::text`,
          filledSquads: sql<number>`count(*) filter (where ${squads.status} = 'filled')::int`,
          bought: sql<string>`coalesce(sum(${squads.usdcIn}) filter (where ${squads.status} = 'filled'), 0)::text`,
        })
        .from(squads)
        .where(eq(squads.chainId, chainId))
        .groupBy(squads.stock);
      const holders = await db
        .select({ stock: squads.stock, holders: sql<number>`count(distinct ${seats.member})::int` })
        .from(seats)
        .innerJoin(squads, and(eq(squads.chainId, seats.chainId), eq(squads.squadId, seats.squadId)))
        .where(and(eq(seats.chainId, chainId), eq(squads.status, 'filled'), eq(seats.refunded, false)))
        .groupBy(squads.stock);

      const [routes, prices, equiv] = await Promise.all([
        baseRoutes().catch(() => ({}) as Awaited<ReturnType<typeof baseRoutes>>),
        listPrices(rows.map((r) => ({ address: r.address, symbol: r.symbol, priceFeed: r.priceFeed, multiplier: r.multiplier }))),
        equivalents().catch(() => [] as Equivalent[]),
      ]);
      const byStock = new Map(activity.map((a) => [a.stock, a]));
      const holderCount = new Map(holders.map((h) => [h.stock, h.holders]));
      const used = new Set<string>();
      const xinfo = (e: Equivalent) => ({ mint: e.mint, costPct: e.costPct, liquidityUsd: e.liquidityUsd });

      const merged = rows.map(({ chainId: _c, active: _a, priceFeed: _f, totalSupply, firstMintAt: _m, ...s }) => {
        const a = byStock.get(s.address);
        // A route: a router passed the price check (market/routable.ts). Its DexScreener pool, if any, is `market`.
        const route = routes[s.address.toLowerCase()] ?? null;
        const market = route?.pool ?? null;
        const supply = totalSupply == null ? null : Number(totalSupply);
        // A stock with no market on Base is offered through a 1:1 equivalent from another issuer, if one passes.
        const eq = route ? null : pickEquivalent(equiv, s);
        if (eq) used.add(eq.mint);
        /**
         * base: buy the Coinbase token on Base. equivalent: buy another issuer's token (on Solana).
         * issued: Coinbase tokens exist but nothing can fill a buy. not_issued: no tokens exist yet.
         */
        const state: StockState = route ? 'base' : eq ? 'equivalent' : supply && supply > 0 ? 'issued' : 'not_issued';
        return {
          ...s,
          supply,
          price: prices.get(s.address.toLowerCase()) ?? null,
          /** The deepest DexScreener USDC pool on Base; null when it has none (it may still trade: see `route`). */
          market,
          /** How it's bought on Base (routers that passed the price check); null means no market on Base. */
          route,
          state,
          equivalent: eq,
          /** Which chain it's bought on, for the badge: Base with a market, Solana through an equivalent. */
          chain: (eq ? 'solana' : 'base') as 'base' | 'solana',
          xstock: eq ? xinfo(eq) : null,
          buyable: state === 'base' || state === 'equivalent',
          openSquads: a?.openSquads ?? 0,
          stacked: a?.stacked ?? '0',
          filledSquads: a?.filledSquads ?? 0,
          bought: a?.bought ?? '0',
          holders: holderCount.get(s.address) ?? 0,
        };
      });
      // Equivalents for stocks Coinbase doesn't list at all get their own rows, keyed by their Solana mint.
      const solanaOnly = equiv
        .filter((e) => !used.has(e.mint) && e.price != null)
        .map((e) => ({
          address: e.mint,
          symbol: e.ticker,
          name: e.name,
          decimals: e.decimals,
          icon: e.logo,
          isin: e.isin,
          multiplier: 1,
          supply: null,
          price: { value: e.price!.toFixed(2), updatedAt: new Date().toISOString(), change24hPct: e.change24hPct, spark: null, source: 'jupiter' as const },
          market: null,
          state: 'equivalent' as StockState,
          equivalent: e,
          chain: 'solana' as const,
          xstock: xinfo(e),
          buyable: true,
          openSquads: 0,
          stacked: '0',
          filledSquads: 0,
          bought: '0',
          holders: 0,
        }));
      const all = [...merged, ...solanaOnly];
      // Stocks you can buy come first, then priced ones you can only watch, then the rest A-Z (rows already
      // arrive sorted by symbol). Inside each group the biggest move today leads.
      const move = (s: (typeof all)[number]) => Math.abs(s.price?.change24hPct ?? 0);
      const rank = (s: (typeof all)[number]) => (s.buyable ? 0 : s.price ? 1 : 2);
      return { stocks: all.sort((a, b) => rank(a) - rank(b) || move(b) - move(a)) };
}

/** See buildStockList: what can be done with a stock today. */
export type StockState = 'base' | 'equivalent' | 'issued' | 'not_issued';

export async function squadRoutes(app: FastifyInstance) {
  // Every listed stock with what Stokd knows about it: squad activity from our own tables, and the
  // Chainlink NAV when the stock has a feed. A stock with no feed simply has no price, never a made-up one.
  // The same for everyone and costly (a NAV read per stock), so built once and shared for 30 seconds;
  // the indexer drops it as soon as squad activity changes.
  app.get('/v1/stocks', () => shared(STOCKS_KEY, STOCKS_TTL, buildStockList));

  app.get('/v1/squads', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req) => {
    const q = parse(listQuery, req.query);
    // Lists change only when the indexer writes, and it drops these when it does.
    const limit = q.status === 'open' ? Math.min(q.limit, 50) : q.limit;
    const load = async () => {
      const where = [eq(squads.chainId, chainId)];
      if (q.status) where.push(eq(squads.status, q.status));
      if (q.stock) where.push(eq(squads.stock, q.stock));
      if (q.creator) where.push(eq(squads.creator, q.creator));
      if (q.before) {
        // Keyset on (created_at, squad_id), so squads created in the same instant are neither skipped nor repeated.
        const { at, id } = q.before;
        where.push(
          id === null
            ? lt(squads.createdAt, at)
            : or(lt(squads.createdAt, at), and(eq(squads.createdAt, at), lt(squads.squadId, id)))!,
        );
      }
      if (q.member) {
        where.push(
          inArray(
            squads.squadId,
            db
              .select({ id: seats.squadId })
              .from(seats)
              .where(and(eq(seats.chainId, chainId), eq(seats.member, q.member))),
          ),
        );
      }

      const rows = await db
        .select({ squad: squads, stock: stocks })
        .from(squads)
        .leftJoin(stocks, and(eq(stocks.chainId, squads.chainId), eq(stocks.address, squads.stock)))
        .where(and(...where))
        // Open feeds put the squads closest to filling first.
        .orderBy(
          ...(q.status === 'open'
            ? [desc(sql`${squads.seatsTaken}::float / ${squads.seats}`), asc(squads.deadline)]
            : [desc(squads.createdAt), desc(squads.squadId)]),
        )
        // The open feed has no cursor (it is ordered by how full each squad is), so it stays one page of at most 50.
        .limit(limit);

      const last = rows.at(-1);
      return {
        squads: rows.map((r) => toSquad(r.squad, r.stock)),
        nextCursor: rows.length === limit && q.status !== 'open' && last ? `${last.squad.createdAt.toISOString()}|${last.squad.squadId}` : null,
      };
    };
    // Only the first pages everyone shares are cached. A filter by wallet or a cursor is a value the caller
    // picks freely: caching those would let anyone fill the cache with one-off keys.
    return q.member || q.creator || q.before ? load() : shared(`squads:list:${JSON.stringify(q)}`, 15, load);
  });

  // What a member hands Squad.fill: the router calldata for the whole pot (the Squad contract swaps, so it is
  // the router's user and receiver) and the price floor, signed by the quote key. The floor comes from the
  // router's own quote fetched right here, never from the caller. Mainnet only: that is where the router is.
  app.get(
    '/v1/squads/:squadId/fill',
    { preHandler: requireAuth, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (req) => {
      await assertCanTrade(req, 'squads');
      assertBuyingOpen();
      const { squadId } = parse(z.object({ squadId: squadParam }), req.params);
      const { slippageBps } = parse(z.object({ slippageBps: z.coerce.number().int().min(10).max(SIGNED_MAX_SLIPPAGE_BPS).default(100) }), req.query);
      if (chainId !== 8453 || !env.SQUAD_ADDRESS) throw new HttpError(409, 'fill_unavailable', 'Squad buys run on Base mainnet only.');

      const [row] = await db
        .select({ squad: squads, stock: stocks })
        .from(squads)
        .leftJoin(stocks, and(eq(stocks.chainId, MARKET_CHAIN_ID), eq(stocks.address, squads.stock)))
        .where(and(eq(squads.chainId, chainId), eq(squads.squadId, squadId)));
      if (!row) throw new HttpError(404, 'not_found', 'Squad not found');
      if (row.squad.status !== 'open') throw new HttpError(409, 'not_open', 'This squad has already been filled or refunded.');
      if (row.squad.seatsTaken < row.squad.seats) throw new HttpError(409, 'not_full', 'Every seat has to be taken first.');
      if (!row.stock) throw new HttpError(409, 'not_tradable', 'This stock has no market on Base yet.');
      // Squad.fill pins Velora's router: a stock only KyberSwap routes can't be filled by the contract.
      const fillRoute = await baseRoute(row.stock.address);
      if (!fillRoute || (fillRoute.via.length && !fillRoute.via.includes('velora'))) {
        throw new HttpError(409, 'not_tradable', 'This stock can’t be bought by a squad right now.');
      }
      const member = await db.query.seats.findFirst({
        where: and(eq(seats.chainId, chainId), eq(seats.squadId, squadId), eq(seats.member, req.address)),
      });
      if (!member) throw new HttpError(403, 'not_member', 'Only a member of this squad can buy for it.');

      const pot = BigInt(row.squad.seatPrice) * BigInt(row.squad.seats);
      const { quote, swapData } = await buildSwap({
        side: 'buy',
        token: row.stock.address as Address,
        tokenDecimals: row.stock.decimals,
        amountIn: pot,
        slippageBps,
        taker: req.address,
        beneficiary: env.SQUAD_ADDRESS,
      });
      // Everyone's pot rides on this floor: it is checked against Stokd's own price, and never signed without one.
      const minStockOut = await signedFloor(row.stock, quote, slippageBps);
      const signed = await signFill({ chainId, squad: env.SQUAD_ADDRESS, squadId: BigInt(squadId), minStockOut });
      return { squadId, quote: { ...quote, minOut: minStockOut.toString() }, swapData, minStockOut: minStockOut.toString(), poolId: '0', ...signed };
    },
  );

  app.get('/v1/squads/:squadId', { config: { rateLimit: { max: 240, timeWindow: '1 minute' } } }, async (req) => {
    const { squadId } = parse(z.object({ squadId: squadParam }), req.params);
    return shared(`squads:one:${squadId}`, 15, async () => {
      const [row] = await db
        .select({ squad: squads, stock: stocks })
        .from(squads)
        .leftJoin(stocks, and(eq(stocks.chainId, squads.chainId), eq(stocks.address, squads.stock)))
        .where(and(eq(squads.chainId, chainId), eq(squads.squadId, squadId)));
      if (!row) throw new HttpError(404, 'not_found', 'Squad not found');

      const members = await db
        .select({ seat: seats, user: users })
        .from(seats)
        .leftJoin(users, eq(users.address, seats.member))
        .where(and(eq(seats.chainId, chainId), eq(seats.squadId, squadId)))
        .orderBy(asc(seats.takenAt));

      return {
        squad: toSquad(row.squad, row.stock),
        members: members.map(({ seat, user }) => ({
          ...(user ? toPublicUser(user) : { address: seat.member, handle: null, avatar: null }),
          payer: seat.payer,
          amount: seat.amount,
          shares: seat.shares,
          refunded: seat.refunded,
          takenAt: seat.takenAt,
        })),
      };
    });
  });

  // Boost vault for any wallet (the "Their portfolio" screen reads this too).
  app.get('/v1/wallets/:address/boosts', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req) => {
    const { address } = parse(z.object({ address: addressParam }), req.params);
    const q = parse(z.object({ limit: pageLimit, before: cursorParam }), req.query);
    // Keyset on (vests_at, pool_id, squad_id), ascending like the list.
    const cur = decodeCursor(z.tuple([isoTime, uintDigits, uintDigits]), q.before);
    const rows = await db
      .select({ grant: boostGrants, pool: boostPools, symbol: stocks.symbol, decimals: stocks.decimals, icon: stocks.icon })
      .from(boostGrants)
      .innerJoin(
        boostPools,
        and(eq(boostPools.chainId, boostGrants.chainId), eq(boostPools.poolId, boostGrants.poolId)),
      )
      .leftJoin(stocks, and(eq(stocks.chainId, MARKET_CHAIN_ID), eq(stocks.address, boostPools.stock)))
      .where(
        and(
          eq(boostGrants.chainId, chainId),
          eq(boostGrants.member, address),
          cur ? sql`(${boostGrants.vestsAt}, ${boostGrants.poolId}, ${boostGrants.squadId}) > (${cur[0]}::timestamptz, ${cur[1]}::numeric, ${cur[2]}::numeric)` : undefined,
        ),
      )
      .orderBy(asc(boostGrants.vestsAt), asc(boostGrants.poolId), asc(boostGrants.squadId))
      .limit(q.limit);
    const lastGrant = rows.at(-1)?.grant;
    return {
      nextCursor:
        rows.length === q.limit && lastGrant ? encodeCursor([lastGrant.vestsAt.toISOString(), lastGrant.poolId, lastGrant.squadId]) : null,
      boosts: rows.map(({ grant, pool, symbol, decimals, icon }) => ({
        poolId: grant.poolId,
        squadId: grant.squadId,
        stock: pool.stock,
        symbol,
        decimals,
        icon,
        sponsor: pool.sponsor,
        stockAmount: grant.stockAmount,
        usdcSpent: grant.usdcSpent,
        vestsAt: grant.vestsAt,
        status: grant.status,
      })),
    };
  });

  // Sponsor console: spend, buyers and cost per real buyer, per pool.
  app.get('/v1/sponsors/:address/pools', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req) => {
    const { address } = parse(z.object({ address: addressParam }), req.params);
    const q = parse(z.object({ limit: pageLimit, before: cursorParam }), req.query);
    // Keyset on (created_at, pool_id), newest first.
    const cur = decodeCursor(z.tuple([isoTime, uintDigits]), q.before);
    const pools = await db
      .select({
        pool: boostPools,
        buyers: sql<number>`count(distinct ${boostGrants.member})::int`,
        // A real buyer is one who did not sell inside the vest.
        stayed: sql<number>`count(distinct ${boostGrants.member}) filter (where ${boostGrants.status} <> 'forfeited')::int`,
      })
      .from(boostPools)
      .leftJoin(
        boostGrants,
        and(eq(boostGrants.chainId, boostPools.chainId), eq(boostGrants.poolId, boostPools.poolId)),
      )
      .where(
        and(
          eq(boostPools.chainId, chainId),
          eq(boostPools.sponsor, address),
          cur ? sql`(${boostPools.createdAt}, ${boostPools.poolId}) < (${cur[0]}::timestamptz, ${cur[1]}::numeric)` : undefined,
        ),
      )
      .groupBy(boostPools.chainId, boostPools.poolId)
      .orderBy(desc(boostPools.createdAt), desc(boostPools.poolId))
      .limit(q.limit);
    const lastPool = pools.at(-1)?.pool;

    return {
      nextCursor: pools.length === q.limit && lastPool ? encodeCursor([lastPool.createdAt.toISOString(), lastPool.poolId]) : null,
      pools: pools.map(({ pool, buyers, stayed }) => ({
        poolId: pool.poolId,
        stock: pool.stock,
        rateBps: pool.rateBps,
        capPerBuyer: pool.capPerBuyer,
        gate: pool.gate,
        endsAt: pool.endsAt,
        deposited: pool.deposited,
        spent: pool.spent,
        withdrawn: pool.withdrawn,
        remaining: (BigInt(pool.deposited) - BigInt(pool.spent) - BigInt(pool.withdrawn)).toString(),
        buyers,
        realBuyers: stayed,
        /** USDC base units spent per buyer who held through the vest. */
        costPerRealBuyer: stayed > 0 ? (BigInt(pool.spent) / BigInt(stayed)).toString() : null,
      })),
    };
  });

  // Live counter for the marketing site.
  // Where the squad contracts are, so the app sends its calls to the right chain and address.
  app.get('/v1/config', async () => {
    let testStocks: Record<string, string> | null = null;
    try {
      testStocks = env.TESTNET_STOCKS ? (JSON.parse(env.TESTNET_STOCKS) as Record<string, string>) : null;
    } catch {
      testStocks = null;
    }
    // The one router the squad contract is allowed to swap through (a mock on the testnet).
    let router: string | null = null;
    if (env.SQUAD_ADDRESS) {
      try {
        router = await shared('config:router', 3600, () =>
          publicClient.readContract({ address: env.SQUAD_ADDRESS as Address, abi: parseAbi(['function router() view returns (address)']), functionName: 'router' }),
        );
      } catch {
        router = null;
      }
    }
    return {
      router,
      squadChainId: env.SQUAD_CHAIN_ID,
      testnet: env.SQUAD_CHAIN_ID !== 8453,
      squad: env.SQUAD_ADDRESS ?? null,
      boost: env.BOOST_ADDRESS ?? null,
      allowance: env.ALLOWANCE_ADDRESS ?? null,
      /** Who AI agents spend through (Base Account spend permissions). Null: agent buying is off. */
      agentSpender,
      usdc: env.USDC_ADDRESS ?? null,
      /** Only on a testnet: the stand-in token to use for each stock symbol. */
      testStocks,
    };
  });

  app.get('/v1/stats', async () => {
    const [squadStats] = await db
      .select({
        squadsFilled: sql<number>`count(*) filter (where ${squads.status} = 'filled')::int`,
        usdcVolume: sql<string>`coalesce(sum(${squads.usdcIn}) filter (where ${squads.status} = 'filled'), 0)::text`,
      })
      .from(squads)
      .where(eq(squads.chainId, chainId));
    const [buyerStats] = await db
      .select({ uniqueBuyers: sql<number>`count(distinct ${seats.member})::int` })
      .from(seats)
      .innerJoin(squads, and(eq(squads.chainId, seats.chainId), eq(squads.squadId, seats.squadId)))
      .where(and(eq(seats.chainId, chainId), eq(squads.status, 'filled')));
    const [poolStats] = await db
      .select({
        boostPaid: sql<string>`coalesce(sum(${boostPools.spent}), 0)::text`,
        fundedPools: sql<number>`count(*)::int`,
      })
      .from(boostPools)
      .where(eq(boostPools.chainId, chainId));
    return { chainId, ...squadStats, ...buyerStats, ...poolStats };
  });
}
