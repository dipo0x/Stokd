/**
 * Sponsored squads (the Allowance contract): what a signed-in wallet funds or is funded with, one grant
 * in full, and the router calldata a member or sponsor hands the contract for a buy. Everything here is
 * read from the indexed tables; the contract is the source of truth and the wallet does the sending.
 */
import { and, asc, desc, eq, gt, inArray, lt, or, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Address } from 'viem';
import { z } from 'zod';

import { requireAuth } from '../auth/session.js';
import { db, schema } from '../db/client.js';
import { assertCanTrade, declaredReason } from '../geo/eligibility.js';
import { signBuy } from '../chain/quotes.js';
import { signedFloor, SIGNED_MAX_SLIPPAGE_BPS } from '../market/signedFloor.js';
import { env } from '../env.js';
import { HttpError, addressParam, cursorParam, decodeCursor, encodeCursor, isoTime, pageLimit, parse, uintDigits, uintString } from '../http.js';
import { baseRoute } from '../market/routable.js';
import { assertBuyingOpen } from '../market/session.js';
import { buildSwap } from '../market/swap.js';
import { MARKET_CHAIN_ID } from '../market/sync.js';
import { toPublicUser } from './users.js';

const { allowances, allowanceStocks, allowanceRequests, allowanceBuys, stocks, users } = schema;
const chainId = env.SQUAD_CHAIN_ID;
const WEEK_MS = 7 * 24 * 3600 * 1000;
/** What the contract's remainingThisWeek returns when weeklyCap is 0 (no limit). */
const UINT256_MAX = ((1n << 256n) - 1n).toString();

type GrantRow = typeof allowances.$inferSelect;
type StockRow = typeof stocks.$inferSelect;
type UserRow = typeof users.$inferSelect;

const grantParams = z.object({ grantId: uintString });
const listQuery = z.object({ limit: pageLimit, before: cursorParam });
const detailQuery = z.object({ limit: pageLimit, requestsBefore: cursorParam, buysBefore: cursorParam });
const grantCursor = z.tuple([z.boolean(), isoTime, uintDigits]);
const requestCursor = z.tuple([isoTime, uintDigits]);
const buyCursor = z.tuple([isoTime, z.string().regex(/^0x[0-9a-fA-F]{64}$/), z.number().int().min(0)]);
const swapQuery = z.object({
  stock: addressParam,
  /** USDC base units. */
  amount: uintString,
  slippageBps: z.coerce.number().int().min(10).max(SIGNED_MAX_SLIPPAGE_BPS).default(100),
});

/** Same rule as the contract: once the window is 7 days old it starts again, with nothing spent. */
function weekNow(g: GrantRow, now = new Date()) {
  const rolled = now.getTime() >= g.weekStart.getTime() + WEEK_MS;
  const spentThisWeek = rolled ? 0n : BigInt(g.spentThisWeek);
  const weekStart = rolled ? now : g.weekStart;
  const cap = BigInt(g.weeklyCap);
  const remaining = cap === 0n ? UINT256_MAX : (cap > spentThisWeek ? cap - spentThisWeek : 0n).toString();
  return { weekStart, spentThisWeek: spentThisWeek.toString(), remainingThisWeek: remaining };
}

function person(address: string, user: UserRow | undefined) {
  return user ? toPublicUser(user) : { address, handle: null, avatar: null };
}

function stockView(address: string, s: StockRow | undefined) {
  return s
    ? { address: s.address, symbol: s.symbol, name: s.name, icon: s.icon, decimals: s.decimals }
    : { address, symbol: null, name: null, icon: null, decimals: null };
}

async function usersByAddress(addresses: string[]) {
  const unique = [...new Set(addresses)];
  if (unique.length === 0) return new Map<string, UserRow>();
  const rows = await db.select().from(users).where(inArray(users.address, unique));
  return new Map(rows.map((u) => [u.address, u]));
}

async function stocksByAddress(addresses: string[]) {
  const unique = [...new Set(addresses)];
  if (unique.length === 0) return new Map<string, StockRow>();
  const rows = await db
    .select()
    .from(stocks)
    .where(and(eq(stocks.chainId, MARKET_CHAIN_ID), inArray(stocks.address, unique)));
  return new Map(rows.map((s) => [s.address, s]));
}

/** AllowanceView for each grant, with the people, allowed stocks and pending counts looked up in bulk. */
async function toViews(grants: GrantRow[]) {
  if (grants.length === 0) return [];
  const ids = grants.map((g) => g.grantId);
  const [allowedRows, pendingRows] = await Promise.all([
    db
      .select()
      .from(allowanceStocks)
      .where(and(eq(allowanceStocks.chainId, chainId), inArray(allowanceStocks.grantId, ids), eq(allowanceStocks.allowed, true))),
    db
      .select({ grantId: allowanceRequests.grantId, pending: sql<number>`count(*)::int` })
      .from(allowanceRequests)
      .where(
        and(eq(allowanceRequests.chainId, chainId), inArray(allowanceRequests.grantId, ids), eq(allowanceRequests.status, 'pending')),
      )
      .groupBy(allowanceRequests.grantId),
  ]);
  const [people, stockRows] = await Promise.all([
    usersByAddress(grants.flatMap((g) => [g.sponsor, g.member])),
    stocksByAddress(allowedRows.map((r) => r.stock)),
  ]);
  const pending = new Map(pendingRows.map((r) => [r.grantId, r.pending]));
  const now = new Date();

  return grants.map((g) => {
    const week = weekNow(g, now);
    return {
      grantId: g.grantId,
      sponsor: person(g.sponsor, people.get(g.sponsor)),
      member: person(g.member, people.get(g.member)),
      balance: g.balance,
      weeklyCap: g.weeklyCap,
      perBuyCap: g.perBuyCap,
      allowAll: g.allowAll,
      closed: g.closed,
      spentThisWeek: week.spentThisWeek,
      weekStart: week.weekStart.toISOString(),
      remainingThisWeek: week.remainingThisWeek,
      allowed: allowedRows
        .filter((r) => r.grantId === g.grantId)
        .map((r) => {
          const s = stockRows.get(r.stock);
          return { address: r.stock, symbol: s?.symbol ?? null, name: s?.name ?? null, icon: s?.icon ?? null };
        }),
      pendingRequests: pending.get(g.grantId) ?? 0,
      createdAt: g.createdAt.toISOString(),
    };
  });
}

async function grantRow(grantId: string) {
  const row = await db.query.allowances.findFirst({
    where: and(eq(allowances.chainId, chainId), eq(allowances.grantId, grantId)),
  });
  if (!row) throw new HttpError(404, 'not_found', 'No such allowance');
  return row;
}

/** Only the two people in a grant may read it. */
function requireParty(grant: GrantRow, address: string) {
  if (grant.sponsor !== address && grant.member !== address) {
    throw new HttpError(403, 'forbidden', 'This allowance is not yours');
  }
}

export async function allowanceRoutes(app: FastifyInstance) {
  app.register(async (authed) => {
    authed.addHook('preHandler', requireAuth);

    // Grants the signed-in wallet funds, and grants it is funded by. Open ones first, newest first.
    authed.get('/v1/me/allowances', async (req) => {
      const q = parse(listQuery, req.query);
      const cursor = decodeCursor(grantCursor, q.before);
      // Keyset on (closed asc, created_at desc, grant_id desc), the order the list is shown in.
      const after = cursor
        ? or(
            gt(allowances.closed, cursor[0]),
            and(
              eq(allowances.closed, cursor[0]),
              or(
                lt(allowances.createdAt, new Date(cursor[1])),
                and(eq(allowances.createdAt, new Date(cursor[1])), sql`${allowances.grantId} < ${cursor[2]}::numeric`),
              ),
            ),
          )
        : undefined;
      const rows = await db
        .select()
        .from(allowances)
        .where(and(eq(allowances.chainId, chainId), or(eq(allowances.sponsor, req.address), eq(allowances.member, req.address)), after))
        .orderBy(asc(allowances.closed), desc(allowances.createdAt), desc(allowances.grantId))
        .limit(q.limit);
      const views = await toViews(rows);
      const last = rows.at(-1);
      return {
        sponsored: views.filter((v) => v.sponsor.address === req.address),
        received: views.filter((v) => v.member.address === req.address),
        nextCursor: rows.length === q.limit && last ? encodeCursor([last.closed, last.createdAt.toISOString(), last.grantId]) : null,
      };
    });

    // One grant in full: the view, every request and every buy so far, newest first.
    authed.get('/v1/allowances/:grantId', async (req) => {
      const { grantId } = parse(grantParams, req.params);
      const q = parse(detailQuery, req.query);
      const reqCur = decodeCursor(requestCursor, q.requestsBefore);
      const buyCur = decodeCursor(buyCursor, q.buysBefore);
      const grant = await grantRow(grantId);
      requireParty(grant, req.address);

      const [[view], requests, buys] = await Promise.all([
        toViews([grant]),
        db
          .select()
          .from(allowanceRequests)
          .where(
            and(
              eq(allowanceRequests.chainId, chainId),
              eq(allowanceRequests.grantId, grantId),
              reqCur ? sql`(${allowanceRequests.createdAt}, ${allowanceRequests.requestId}) < (${reqCur[0]}::timestamptz, ${reqCur[1]}::numeric)` : undefined,
            ),
          )
          .orderBy(desc(allowanceRequests.createdAt), desc(allowanceRequests.requestId))
          .limit(q.limit),
        db
          .select()
          .from(allowanceBuys)
          .where(
            and(
              eq(allowanceBuys.chainId, chainId),
              eq(allowanceBuys.grantId, grantId),
              buyCur ? sql`(${allowanceBuys.at}, ${allowanceBuys.tx}, ${allowanceBuys.logIndex}) < (${buyCur[0]}::timestamptz, ${buyCur[1]}, ${buyCur[2]}::int)` : undefined,
            ),
          )
          .orderBy(desc(allowanceBuys.at), desc(allowanceBuys.tx), desc(allowanceBuys.logIndex))
          .limit(q.limit),
      ]);
      const lastRequest = requests.at(-1);
      const lastBuy = buys.at(-1);
      const stockRows = await stocksByAddress([...requests.map((r) => r.stock), ...buys.map((b) => b.stock)]);

      return {
        ...view,
        requests: requests.map((r) => ({
          requestId: r.requestId,
          grantId: r.grantId,
          stock: stockView(r.stock, stockRows.get(r.stock)),
          amount: r.amount,
          status: r.status,
          createdAt: r.createdAt.toISOString(),
          resolvedAt: r.resolvedAt ? r.resolvedAt.toISOString() : null,
        })),
        buys: buys.map((b) => ({
          tx: b.tx,
          stock: stockView(b.stock, stockRows.get(b.stock)),
          usdcIn: b.usdcIn,
          stockOut: b.stockOut,
          requestId: b.requestId,
          at: b.at.toISOString(),
        })),
        requestsCursor:
          requests.length === q.limit && lastRequest ? encodeCursor([lastRequest.createdAt.toISOString(), lastRequest.requestId]) : null,
        buysCursor: buys.length === q.limit && lastBuy ? encodeCursor([lastBuy.at.toISOString(), lastBuy.tx, lastBuy.logIndex]) : null,
      };
    });

    // Router calldata for a buy through this grant. The Allowance contract is the one swapping, so it is
    // the router's user and receiver; the member passes `swapData` and `minOut` to `buy`, the sponsor to
    // `approve`. Always USDC -> stock; selling never goes through a grant.
    authed.get('/v1/allowances/:grantId/swap', { config: { rateLimit: { max: 40, timeWindow: '1 minute' } } }, async (req) => {
      await assertCanTrade(req, 'base');
      assertBuyingOpen();
      const { grantId } = parse(grantParams, req.params);
      const q = parse(swapQuery, req.query);
      const grant = await grantRow(grantId);
      requireParty(grant, req.address);
      // The member is the one who gets the stock: when the sponsor approves, the member's declaration counts too.
      if (grant.member !== req.address && (await declaredReason(grant.member, 'base'))) {
        throw new HttpError(451, 'region_restricted', 'The person this allowance is for can’t receive tokenized stocks right now.');
      }
      if (grant.closed) throw new HttpError(409, 'closed', 'This allowance is closed');
      if (!env.ALLOWANCE_ADDRESS) throw new HttpError(503, 'not_configured', 'The allowance contract is not set up');

      const amountIn = BigInt(q.amount);
      if (amountIn <= 0n) throw new HttpError(400, 'invalid_request', 'Amount must be above zero');
      const [stock, route] = await Promise.all([
        db.query.stocks.findFirst({ where: and(eq(stocks.chainId, MARKET_CHAIN_ID), eq(stocks.address, q.stock)) }),
        baseRoute(q.stock),
      ]);
      if (!stock) throw new HttpError(404, 'not_found', 'No such stock');
      // The allowance contract pins Velora's router: a stock only KyberSwap routes can't be bought from it.
      // (`via` is empty only before the first route scan, when the DexScreener pool stands in.)
      if (!route || (route.via.length && !route.via.includes('velora'))) {
        throw new HttpError(409, 'not_tradable', 'This stock can’t be bought from an allowance yet.');
      }

      const { quote, swapData } = await buildSwap({
        side: 'buy',
        token: stock.address as Address,
        tokenDecimals: stock.decimals,
        amountIn,
        slippageBps: q.slippageBps,
        taker: req.address,
        beneficiary: env.ALLOWANCE_ADDRESS,
      });
      // The member spends the sponsor's money, so the contract only accepts a floor the quote key signed, and the
      // floor is checked against Stokd's own price, never signed without one.
      const minOut = await signedFloor(stock, quote, q.slippageBps);
      const signed = await signBuy({
        chainId: 8453,
        allowance: env.ALLOWANCE_ADDRESS,
        grantId: BigInt(grantId),
        stock: stock.address as Address,
        amount: amountIn,
        minOut,
      });
      return { quote: { ...quote, minOut: minOut.toString() }, swapData, minOut: minOut.toString(), ...signed };
    });
  });
}
