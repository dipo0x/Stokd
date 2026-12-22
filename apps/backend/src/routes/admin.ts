/**
 * The admin dashboard's API (/admin on the website). Read only: nothing here changes data.
 *
 * Who is an admin: a signed-in session whose wallet is in ADMIN_ADDRESSES, or whose verified account email is in
 * ADMIN_EMAILS (env.ts). Everyone else gets 403, and with both lists empty nobody gets in. Every admin read is logged
 * with the admin's wallet and the path.
 *
 * Lists take search, filters, a sort column from a fixed list (never raw input in ORDER BY), a direction and a page,
 * and answer { rows, total, page, pageSize }. Token amounts come back as decimal strings in base units, as everywhere
 * else in the API (USDC = 6 decimals).
 */
import { eq, sql, type SQL } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import { requireAuth } from '../auth/session.js';
import { db, schema } from '../db/client.js';
import { env } from '../env.js';
import { HttpError, parse } from '../http.js';
import { MAX_ATTEMPTS } from '../push/expo.js';

// ---------------------------------------------------------------- who is an admin

/** Whether this wallet may use the admin dashboard. */
export async function isAdmin(address: string): Promise<boolean> {
  const wallet = address.toLowerCase();
  if (env.ADMIN_ADDRESSES.has(wallet)) return true;
  if (env.ADMIN_EMAILS.size === 0) return false;
  const u = await db.query.users.findFirst({ where: eq(schema.users.address, wallet), columns: { email: true } });
  return !!u?.email && env.ADMIN_EMAILS.has(u.email.toLowerCase());
}

/** preHandler: a valid session (requireAuth) whose wallet is an admin's. */
export async function requireAdmin(req: FastifyRequest, reply: FastifyReply) {
  await requireAuth(req, reply);
  if (reply.sent) return;
  if (!(await isAdmin(req.address))) {
    return reply.code(403).send({ error: 'not_admin', message: 'This account is not an admin' });
  }
  req.log.info({ admin: req.address, url: req.url }, 'admin read');
}

// ---------------------------------------------------------------- query helpers

/** Rows of a raw query. postgres-js answers with the rows themselves; PGlite (the tests) with { rows }. */
async function rows<T>(q: SQL): Promise<T[]> {
  const r = (await db.execute(q)) as unknown;
  return (Array.isArray(r) ? r : (r as { rows: T[] }).rows) as T[];
}

/** Escapes LIKE wildcards in what someone typed, so `50%` searches for "50%". */
const like = (s: string) => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'must be YYYY-MM-DD');
const yesNo = z.enum(['yes', 'no']).optional();

const paging = {
  q: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().refine((v) => [10, 25, 50, 100].includes(v), 'must be 10, 25, 50 or 100').default(25),
  dir: z.enum(['asc', 'desc']).default('desc'),
  from: day.optional(),
  to: day.optional(),
};

/** `where a and b and c`, or nothing. */
const whereOf = (conds: SQL[]) => (conds.length ? sql`where ${sql.join(conds, sql` and `)}` : sql``);

/** created_at window from the from / to days (both inclusive, UTC). */
function between(col: SQL, from?: string, to?: string): SQL[] {
  const out: SQL[] = [];
  if (from) out.push(sql`${col} >= ${from}::date`);
  if (to) out.push(sql`${col} < ${to}::date + 1`);
  return out;
}

/** ORDER BY from a fixed map of sort keys; ties broken by `tie` so pages never shuffle. */
function orderOf(map: Record<string, string>, sort: string, dir: 'asc' | 'desc', tie: string): SQL {
  // Own keys only: `sort` is validated by each route's enum, but never let a name like `constructor` reach SQL.
  const col = Object.hasOwn(map, sort) ? map[sort]! : Object.values(map)[0]!;
  return sql.raw(`order by ${col} ${dir} nulls last, ${tie} ${dir}`);
}

function page<T extends { total?: number }>(list: T[], p: { page: number; pageSize: number }) {
  const total = Number(list[0]?.total ?? 0);
  return { rows: list.map(({ total: _t, ...r }) => r), total, page: p.page, pageSize: p.pageSize };
}

const limitOf = (p: { page: number; pageSize: number }) => sql`limit ${p.pageSize} offset ${(p.page - 1) * p.pageSize}`;

// ---------------------------------------------------------------- routes

export async function adminRoutes(app: FastifyInstance) {
  app.register(async (admin) => {
    admin.addHook('preHandler', requireAdmin);
    const limits = { config: { rateLimit: { max: 240, timeWindow: '1 minute' } } };
    const squadChain = env.SQUAD_CHAIN_ID;
    const stockChain = env.CHAIN_ID;

    admin.get('/v1/admin/me', limits, async (req) => ({ admin: true, address: req.address }));

    // ------------------------------------------------------------ overview: headline numbers and breakdowns
    admin.get('/v1/admin/overview', limits, async () => {
      const [k] = await rows<Record<string, string | number | null>>(sql`
        select
          (select count(*)::int from users) as users_total,
          (select count(*)::int from users where created_at > now() - interval '1 day') as users_1d,
          (select count(*)::int from users where created_at > now() - interval '7 days') as users_7d,
          (select count(*)::int from users where created_at > now() - interval '30 days') as users_30d,
          (select count(*)::int from users where created_at > now() - interval '60 days' and created_at <= now() - interval '30 days') as users_prev_30d,
          (select count(*)::int from users where handle is not null) as users_with_handle,
          (select count(*)::int from users where email is not null) as users_with_email,
          (select count(*)::int from users where email is not null and email_opt_in) as users_email_opt_in,
          (select count(*)::int from users where not_us_person_at is not null) as users_eligible,
          (select count(*)::int from users where pin_hash is not null) as users_with_pin,
          (select count(*)::int from users where solana_address is not null) as users_with_solana,
          (select count(distinct address)::int from passkeys) as users_with_passkey,
          (select count(*)::int from users u where exists (select 1 from seats s where s.member = u.address and s.chain_id = ${squadChain})
             or exists (select 1 from xstock_orders o where o.user_id = u.id and o.status = 'success')) as investors,
          (select count(*)::int from passkeys) as passkeys_total,

          (select count(*)::int from squads where chain_id = ${squadChain}) as squads_total,
          (select count(*)::int from squads where chain_id = ${squadChain} and status = 'open') as squads_open,
          (select count(*)::int from squads where chain_id = ${squadChain} and status = 'filled') as squads_filled,
          (select count(*)::int from squads where chain_id = ${squadChain} and status = 'refunded') as squads_refunded,
          (select count(*)::int from squads where chain_id = ${squadChain} and status = 'open' and deadline < now()) as squads_overdue,
          (select count(*)::int from squads where chain_id = ${squadChain} and created_at > now() - interval '30 days') as squads_30d,
          (select count(*)::int from seats where chain_id = ${squadChain}) as seats_total,
          (select count(distinct member)::int from seats where chain_id = ${squadChain}) as seat_holders,
          (select coalesce(sum(amount), 0)::text from seats where chain_id = ${squadChain} and not refunded) as seat_volume,
          (select coalesce(sum(amount), 0)::text from seats where chain_id = ${squadChain} and not refunded and taken_at > now() - interval '30 days') as seat_volume_30d,
          (select coalesce(sum(usdc_in), 0)::text from squads where chain_id = ${squadChain} and status = 'filled') as squads_bought,
          (select count(*)::int from squad_messages where chain_id = ${squadChain}) as squad_messages,

          (select count(*)::int from xstock_orders) as orders_total,
          (select count(*)::int from xstock_orders where status = 'success') as orders_success,
          (select count(*)::int from xstock_orders where status = 'pending') as orders_pending,
          (select count(*)::int from xstock_orders where status in ('failure', 'refund')) as orders_failed,
          (select coalesce(sum(amount_in), 0)::text from xstock_orders where status = 'success') as orders_volume,
          (select coalesce(sum(amount_in), 0)::text from xstock_orders where status = 'success' and created_at > now() - interval '30 days') as orders_volume_30d,
          (select count(distinct user_id)::int from xstock_orders where status = 'success') as order_buyers,
          (select count(*)::int from xstock_orders where attestation_uid is not null) as orders_attested,

          (select count(*)::int from agent_connections where revoked_at is null) as agents_active,
          (select count(*)::int from agent_connections) as agents_total,
          (select count(distinct address)::int from agent_connections where revoked_at is null) as agent_users,
          (select count(*)::int from agent_limits) as agent_limits,

          (select count(*)::int from stocks where chain_id = ${stockChain} and active) as stocks_active,
          (select count(*)::int from stocks where chain_id = ${stockChain} and active and price_feed is not null) as stocks_with_feed,
          (select count(*)::int from stocks where chain_id = ${stockChain} and active and total_supply > 0) as stocks_minted,

          (select count(*)::int from price_alerts where triggered_at is null) as alerts_active,
          (select count(*)::int from price_alerts where triggered_at is not null) as alerts_fired,
          (select count(*)::int from push_tokens) as push_devices,
          (select count(*)::int from nearby_presence) as nearby_on,
          (select count(*)::int from boost_pools where chain_id = ${squadChain}) as boost_pools,
          (select count(*)::int from allowances where chain_id = ${squadChain} and not closed) as allowances_open
      `);

      const [sources, countries, platforms, orderStatus, issuers, agentApps, topStocks] = await Promise.all([
        rows<{ key: string | null; n: number }>(sql`select signup_source as key, count(*)::int as n from users group by 1 order by 2 desc`),
        rows<{ key: string | null; n: number }>(sql`select country as key, count(*)::int as n from users group by 1 order by 2 desc limit 12`),
        rows<{ key: string; n: number }>(sql`select platform::text as key, count(*)::int as n from push_tokens group by 1 order by 2 desc`),
        rows<{ key: string; n: number }>(sql`select status as key, count(*)::int as n from xstock_orders group by 1 order by 2 desc`),
        rows<{ key: string; n: number; volume: string }>(sql`select issuer as key, count(*)::int as n, coalesce(sum(amount_in) filter (where status = 'success'), 0)::text as volume from xstock_orders group by 1 order by 2 desc`),
        rows<{ key: string; n: number }>(sql`select client_name as key, count(*)::int as n from agent_connections where revoked_at is null group by 1 order by 2 desc limit 8`),
        rows<{ address: string; symbol: string | null; icon: string | null; squads: number; volume: string }>(sql`
          select q.stock as address, st.symbol, st.icon, count(*)::int as squads, coalesce(sum(q.seats_taken * q.seat_price), 0)::text as volume
          from squads q left join stocks st on st.address = q.stock and st.chain_id = ${stockChain}
          where q.chain_id = ${squadChain}
          group by 1, 2, 3 order by 4 desc, 5 desc limit 8`),
      ]);

      return { kpis: k, sources, countries, platforms, orderStatus, issuers, agentApps, topStocks, squadChainId: squadChain };
    });

    // ------------------------------------------------------------ daily series for the charts
    admin.get('/v1/admin/timeseries', limits, async (req) => {
      const q = parse(z.object({ days: z.coerce.number().int().refine((v) => [7, 30, 90, 180, 365].includes(v)).default(90) }), req.query);
      const series = await rows<{
        day: string; users: number; squads: number; seats: number; seat_volume: string; orders: number; order_volume: string; agents: number;
      }>(sql`
        with d as (
          select generate_series((now() at time zone 'utc')::date - ${q.days - 1}::int, (now() at time zone 'utc')::date, interval '1 day')::date as day
        ),
        u as (select (created_at at time zone 'utc')::date as day, count(*)::int as n from users group by 1),
        sq as (select (created_at at time zone 'utc')::date as day, count(*)::int as n from squads where chain_id = ${squadChain} group by 1),
        se as (select (taken_at at time zone 'utc')::date as day, count(*)::int as n, sum(amount) as v from seats where chain_id = ${squadChain} and not refunded group by 1),
        o as (select (created_at at time zone 'utc')::date as day, count(*)::int as n, sum(amount_in) filter (where status = 'success') as v from xstock_orders group by 1),
        a as (select (created_at at time zone 'utc')::date as day, count(*)::int as n from agent_connections group by 1)
        select to_char(d.day, 'YYYY-MM-DD') as day,
          coalesce(u.n, 0) as users, coalesce(sq.n, 0) as squads, coalesce(se.n, 0) as seats, coalesce(se.v, 0)::text as seat_volume,
          coalesce(o.n, 0) as orders, coalesce(o.v, 0)::text as order_volume, coalesce(a.n, 0) as agents
        from d
        left join u on u.day = d.day left join sq on sq.day = d.day left join se on se.day = d.day
        left join o on o.day = d.day left join a on a.day = d.day
        order by d.day`);
      const [before] = await rows<{ n: number }>(sql`
        select count(*)::int as n from users where created_at < ((now() at time zone 'utc')::date - ${q.days - 1}::int)::timestamp at time zone 'utc'`);
      return { days: q.days, usersBefore: before?.n ?? 0, series };
    });

    // ------------------------------------------------------------ users
    admin.get('/v1/admin/users', limits, async (req) => {
      const q = parse(
        z.object({
          ...paging,
          sort: z.enum(['created', 'handle', 'country', 'source', 'seats', 'invested', 'orders', 'ordered', 'squads', 'active']).default('created'),
          source: z.enum(['web', 'ios', 'android', 'unknown']).optional(),
          country: z.string().regex(/^([A-Za-z]{2}|none)$/).optional(),
          email: yesNo,
          profile: yesNo,
          eligible: yesNo,
          invested: yesNo,
          passkey: yesNo,
          agent: yesNo,
        }),
        req.query,
      );
      const conds: SQL[] = [];
      if (q.q) {
        const s = like(q.q.replace(/^@/, ''));
        conds.push(sql`(u.handle ilike ${s} or u.email ilike ${s} or u.address ilike ${s} or u.solana_address ilike ${s} or u.id::text = ${q.q})`);
      }
      if (q.source) conds.push(q.source === 'unknown' ? sql`u.signup_source is null` : sql`u.signup_source = ${q.source}`);
      if (q.country) conds.push(q.country === 'none' ? sql`u.country is null` : sql`u.country = ${q.country.toUpperCase()}`);
      if (q.email) conds.push(q.email === 'yes' ? sql`u.email is not null` : sql`u.email is null`);
      if (q.profile) conds.push(q.profile === 'yes' ? sql`u.handle is not null` : sql`u.handle is null`);
      if (q.eligible) conds.push(q.eligible === 'yes' ? sql`u.not_us_person_at is not null` : sql`u.not_us_person_at is null`);
      if (q.invested) conds.push(q.invested === 'yes' ? sql`(s.n > 0 or o.n > 0)` : sql`coalesce(s.n, 0) = 0 and coalesce(o.n, 0) = 0`);
      if (q.passkey) conds.push(q.passkey === 'yes' ? sql`pk.n > 0` : sql`coalesce(pk.n, 0) = 0`);
      if (q.agent) conds.push(q.agent === 'yes' ? sql`ag.n > 0` : sql`coalesce(ag.n, 0) = 0`);
      conds.push(...between(sql`u.created_at`, q.from, q.to));

      const list = await rows<Record<string, unknown> & { total: number }>(sql`
        select u.id, u.address, u.handle, u.avatar, u.country, u.email, u.email_opt_in, u.signup_source,
          u.not_us_person_at, (u.pin_hash is not null) as has_pin, u.solana_address, u.created_at,
          coalesce(s.n, 0) as seats, coalesce(s.amt, 0)::text as invested,
          coalesce(o.n, 0) as orders, coalesce(o.amt, 0)::text as ordered,
          coalesce(c.n, 0) as squads_created, coalesce(pk.n, 0) as passkeys, coalesce(ag.n, 0) as agents,
          greatest(s.last, o.last, pk.last, ag.last) as last_active,
          count(*) over ()::int as total
        from users u
        left join lateral (select count(*)::int as n, sum(amount) filter (where not refunded) as amt, max(taken_at) as last from seats where member = u.address and chain_id = ${squadChain}) s on true
        left join lateral (select count(*)::int as n, sum(amount_in) filter (where status = 'success') as amt, max(created_at) as last from xstock_orders where user_id = u.id) o on true
        left join lateral (select count(*)::int as n from squads where creator = u.address and chain_id = ${squadChain}) c on true
        left join lateral (select count(*)::int as n, max(last_used_at) as last from passkeys where address = u.address) pk on true
        left join lateral (select count(*)::int as n, max(last_used_at) as last from agent_connections where address = u.address and revoked_at is null) ag on true
        ${whereOf(conds)}
        ${orderOf(
          {
            created: 'u.created_at', handle: 'u.handle', country: 'u.country', source: 'u.signup_source', seats: 'coalesce(s.n, 0)',
            invested: 'coalesce(s.amt, 0)', orders: 'coalesce(o.n, 0)', ordered: 'coalesce(o.amt, 0)', squads: 'coalesce(c.n, 0)',
            active: 'greatest(s.last, o.last, pk.last, ag.last)',
          },
          q.sort, q.dir, 'u.id',
        )}
        ${limitOf(q)}`);
      return page(list, q);
    });

    // Everything about one person.
    admin.get('/v1/admin/users/:id', limits, async (req) => {
      const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
      const [user] = await rows<Record<string, unknown> & { address: string }>(sql`
        select id, address, handle, avatar, country, email, email_opt_in, signup_source, not_us_person_at,
          (pin_hash is not null) as has_pin, pin_tries, solana_address, push_squads, push_boosts,
          sessions_valid_after, created_at, updated_at
        from users where id = ${id}`);
      if (!user) throw new HttpError(404, 'not_found', 'No such user');
      const a = user.address;
      const [seats, created, orders, agents, passkeys, devices, alerts, snapshots, limits_] = await Promise.all([
        rows(sql`
          select se.squad_id::text as squad_id, se.member, se.payer, se.amount::text as amount, se.shares::text as shares, se.refunded,
            se.tx_hash, se.taken_at, q.status, st.symbol, st.icon
          from seats se
          join squads q on q.chain_id = se.chain_id and q.squad_id = se.squad_id
          left join stocks st on st.address = q.stock and st.chain_id = ${stockChain}
          where se.chain_id = ${squadChain} and (se.member = ${a} or se.payer = ${a})
          order by se.taken_at desc limit 100`),
        rows(sql`
          select q.squad_id::text as squad_id, q.status, q.seats, q.seats_taken, q.seat_price::text as seat_price, q.deadline, q.created_at, st.symbol, st.icon
          from squads q left join stocks st on st.address = q.stock and st.chain_id = ${stockChain}
          where q.chain_id = ${squadChain} and q.creator = ${a}
          order by q.created_at desc limit 100`),
        rows(sql`
          select request_id, symbol, issuer, route, origin, status, stage, amount_in::text as amount_in, amount_out::text as amount_out,
            base_tx, solana_tx, attestation_uid, created_at
          from xstock_orders where user_id = ${id} order by created_at desc limit 100`),
        rows(sql`select id, client_name, created_at, last_used_at, revoked_at from agent_connections where address = ${a} order by created_at desc`),
        rows(sql`select backed_up, transports, created_at, last_used_at from passkeys where address = ${a} order by created_at desc`),
        rows(sql`select platform::text as platform, created_at from push_tokens where user_id = ${id} order by created_at desc`),
        rows(sql`
          select pa.direction::text as direction, pa.target, pa.created_at, pa.triggered_at, pa.triggered_price, st.symbol
          from price_alerts pa left join stocks st on st.address = pa.stock and st.chain_id = ${stockChain}
          where pa.user_id = ${id} order by pa.created_at desc limit 50`),
        rows(sql`
          select distinct on (d) to_char(d, 'YYYY-MM-DD') as day, value::text as value, invested::text as invested
          from (select (at at time zone 'utc')::date as d, at, value, invested from portfolio_snapshots
                where user_id = ${id} and at > now() - interval '90 days') x
          order by d, at desc`),
        rows(sql`select per_trade::text as per_trade, daily::text as daily, updated_at from agent_limits where address = ${a}`),
      ]);
      return { user, seats, created, orders, agents, passkeys, devices, alerts, snapshots, agentLimits: limits_[0] ?? null };
    });

    // ------------------------------------------------------------ squads
    admin.get('/v1/admin/squads', limits, async (req) => {
      const q = parse(
        z.object({
          ...paging,
          sort: z.enum(['created', 'deadline', 'price', 'seats', 'fill', 'size', 'raised', 'symbol', 'messages']).default('created'),
          status: z.enum(['open', 'filled', 'refunded', 'overdue']).optional(),
          gated: yesNo,
        }),
        req.query,
      );
      const conds: SQL[] = [sql`q.chain_id = ${squadChain}`];
      if (q.q) {
        const s = like(q.q.replace(/^@/, ''));
        const idMatch = /^\d{1,30}$/.test(q.q) ? sql` or q.squad_id = ${q.q}::numeric` : sql``;
        conds.push(sql`(st.symbol ilike ${s} or st.name ilike ${s} or cu.handle ilike ${s} or q.creator ilike ${s} or q.created_tx ilike ${s}${idMatch})`);
      }
      if (q.status === 'overdue') conds.push(sql`q.status = 'open' and q.deadline < now()`);
      else if (q.status) conds.push(sql`q.status = ${q.status}`);
      if (q.gated) conds.push(q.gated === 'yes' ? sql`q.gate is not null` : sql`q.gate is null`);
      conds.push(...between(sql`q.created_at`, q.from, q.to));

      const list = await rows<Record<string, unknown> & { total: number }>(sql`
        select q.chain_id, q.squad_id::text as id, q.creator, cu.handle as creator_handle, cu.id as creator_id, q.stock, st.symbol, st.name, st.icon,
          q.seats, q.seats_taken, q.seat_price::text as seat_price, q.status, q.deadline, q.gate,
          q.usdc_in::text as usdc_in, q.stock_out::text as stock_out, q.created_tx, q.created_at, q.filled_tx, q.filled_at, q.refunded_at,
          (select count(*)::int from squad_messages m where m.chain_id = q.chain_id and m.squad_id = q.squad_id) as messages,
          count(*) over ()::int as total
        from squads q
        left join stocks st on st.address = q.stock and st.chain_id = ${stockChain}
        left join users cu on cu.address = q.creator
        ${whereOf(conds)}
        ${orderOf(
          {
            created: 'q.created_at', deadline: 'q.deadline', price: 'q.seat_price', seats: 'q.seats', fill: 'q.seats_taken::float / q.seats',
            size: 'q.seats * q.seat_price', raised: 'q.seats_taken * q.seat_price', symbol: 'st.symbol', messages: 'messages',
          },
          q.sort, q.dir, 'q.squad_id',
        )}
        ${limitOf(q)}`);
      return page(list, q);
    });

    // ------------------------------------------------------------ seats (every seat taken in a squad)
    admin.get('/v1/admin/seats', limits, async (req) => {
      const q = parse(
        z.object({
          ...paging,
          sort: z.enum(['taken', 'amount', 'symbol', 'squad']).default('taken'),
          refunded: yesNo,
          covered: yesNo,
          status: z.enum(['open', 'filled', 'refunded']).optional(),
        }),
        req.query,
      );
      const conds: SQL[] = [sql`se.chain_id = ${squadChain}`];
      if (q.q) {
        const s = like(q.q.replace(/^@/, ''));
        const idMatch = /^\d{1,30}$/.test(q.q) ? sql` or se.squad_id = ${q.q}::numeric` : sql``;
        conds.push(sql`(st.symbol ilike ${s} or mu.handle ilike ${s} or se.member ilike ${s} or se.payer ilike ${s} or se.tx_hash ilike ${s}${idMatch})`);
      }
      if (q.refunded) conds.push(q.refunded === 'yes' ? sql`se.refunded` : sql`not se.refunded`);
      if (q.covered) conds.push(q.covered === 'yes' ? sql`se.payer <> se.member` : sql`se.payer = se.member`);
      if (q.status) conds.push(sql`q.status = ${q.status}`);
      conds.push(...between(sql`se.taken_at`, q.from, q.to));

      const list = await rows<Record<string, unknown> & { total: number }>(sql`
        select se.chain_id, se.squad_id::text as squad_id, se.member, mu.handle as member_handle, mu.id as member_id, se.payer, se.amount::text as amount,
          se.shares::text as shares, se.refunded, se.tx_hash, se.taken_at, q.status, st.symbol, st.icon,
          count(*) over ()::int as total
        from seats se
        join squads q on q.chain_id = se.chain_id and q.squad_id = se.squad_id
        left join stocks st on st.address = q.stock and st.chain_id = ${stockChain}
        left join users mu on mu.address = se.member
        ${whereOf(conds)}
        ${orderOf({ taken: 'se.taken_at', amount: 'se.amount', symbol: 'st.symbol', squad: 'se.squad_id' }, q.sort, q.dir, 'se.tx_hash')}
        ${limitOf(q)}`);
      return page(list, q);
    });

    // ------------------------------------------------------------ orders (stocks bought off Base: xStocks, Backpack, Ondo)
    admin.get('/v1/admin/orders', limits, async (req) => {
      const q = parse(
        z.object({
          ...paging,
          sort: z.enum(['created', 'updated', 'amount', 'symbol', 'status']).default('created'),
          status: z.enum(['pending', 'success', 'failure', 'refund']).optional(),
          issuer: z.enum(['xstocks', 'backpack', 'ondo']).optional(),
          route: z.enum(['relay', 'ondo']).optional(),
          origin: z.enum(['phone', 'web']).optional(),
          attested: yesNo,
        }),
        req.query,
      );
      const conds: SQL[] = [];
      if (q.q) {
        const s = like(q.q.replace(/^@/, ''));
        conds.push(sql`(o.symbol ilike ${s} or u.handle ilike ${s} or u.email ilike ${s} or u.address ilike ${s} or o.request_id ilike ${s} or o.base_tx ilike ${s} or o.solana_tx ilike ${s})`);
      }
      if (q.status) conds.push(sql`o.status = ${q.status}`);
      if (q.issuer) conds.push(sql`o.issuer = ${q.issuer}`);
      if (q.route) conds.push(sql`o.route = ${q.route}`);
      if (q.origin) conds.push(sql`o.origin = ${q.origin}`);
      if (q.attested) conds.push(q.attested === 'yes' ? sql`o.attestation_uid is not null` : sql`o.attestation_uid is null`);
      conds.push(...between(sql`o.created_at`, q.from, q.to));

      const list = await rows<Record<string, unknown> & { total: number }>(sql`
        select o.request_id, o.user_id, u.handle, u.address, o.side, o.symbol, o.mint, o.amount_in::text as amount_in, o.amount_out::text as amount_out,
          o.status, o.stage, o.route, o.issuer, o.origin, o.base_tx, o.solana_tx, o.attestation_uid, o.created_at, o.updated_at,
          r.last_error as receipt_error, r.tries as receipt_tries,
          count(*) over ()::int as total
        from xstock_orders o
        left join users u on u.id = o.user_id
        left join order_receipts r on r.request_id = o.request_id
        ${whereOf(conds)}
        ${orderOf({ created: 'o.created_at', updated: 'o.updated_at', amount: 'o.amount_in', symbol: 'o.symbol', status: 'o.status' }, q.sort, q.dir, 'o.request_id')}
        ${limitOf(q)}`);
      return page(list, q);
    });

    // ------------------------------------------------------------ stocks
    admin.get('/v1/admin/stocks', limits, async (req) => {
      const q = parse(
        z.object({
          ...paging,
          sort: z.enum(['symbol', 'name', 'supply', 'squads', 'volume', 'alerts', 'created', 'redeemed', 'firstMint']).default('squads'),
          active: yesNo,
          feed: yesNo,
          minted: yesNo,
          squads: yesNo,
        }),
        req.query,
      );
      const conds: SQL[] = [sql`st.chain_id = ${stockChain}`];
      if (q.q) {
        const s = like(q.q);
        conds.push(sql`(st.symbol ilike ${s} or st.name ilike ${s} or st.isin ilike ${s} or st.address ilike ${s})`);
      }
      if (q.active) conds.push(q.active === 'yes' ? sql`st.active` : sql`not st.active`);
      if (q.feed) conds.push(q.feed === 'yes' ? sql`st.price_feed is not null` : sql`st.price_feed is null`);
      if (q.minted) conds.push(q.minted === 'yes' ? sql`st.total_supply > 0` : sql`coalesce(st.total_supply, 0) = 0`);
      if (q.squads) conds.push(q.squads === 'yes' ? sql`sq.n > 0` : sql`coalesce(sq.n, 0) = 0`);
      conds.push(...between(sql`st.first_mint_at`, q.from, q.to));

      const list = await rows<Record<string, unknown> & { total: number }>(sql`
        select st.address, st.symbol, st.name, st.icon, st.decimals, st.active, st.price_feed, st.total_supply::text as total_supply,
          st.multiplier, st.isin, st.first_mint_at,
          coalesce(sq.n, 0) as squads, coalesce(sq.open, 0) as open_squads, coalesce(sq.volume, 0)::text as volume,
          coalesce(al.n, 0) as alerts, coalesce(fl.created, 0) as created_30d, coalesce(fl.redeemed, 0) as redeemed_30d,
          count(*) over ()::int as total
        from stocks st
        left join lateral (
          select count(*)::int as n, count(*) filter (where status = 'open')::int as open, sum(seats_taken * seat_price) as volume
          from squads where chain_id = ${squadChain} and stock = st.address) sq on true
        left join lateral (select count(*)::int as n from price_alerts where stock = st.address and triggered_at is null) al on true
        left join lateral (
          select count(*) filter (where kind = 'created')::int as created, count(*) filter (where kind = 'redeemed')::int as redeemed
          from stock_flows where chain_id = st.chain_id and address = st.address and block_time > now() - interval '30 days') fl on true
        ${whereOf(conds)}
        ${orderOf(
          {
            squads: 'coalesce(sq.n, 0)', symbol: 'st.symbol', name: 'st.name', supply: 'st.total_supply', volume: 'coalesce(sq.volume, 0)',
            alerts: 'coalesce(al.n, 0)', created: 'coalesce(fl.created, 0)', redeemed: 'coalesce(fl.redeemed, 0)', firstMint: 'st.first_mint_at',
          },
          q.sort, q.dir, 'st.address',
        )}
        ${limitOf(q)}`);
      return page(list, q);
    });

    // ------------------------------------------------------------ agents (AI apps connected to accounts)
    admin.get('/v1/admin/agents', limits, async (req) => {
      const q = parse(
        z.object({
          ...paging,
          sort: z.enum(['created', 'used', 'client', 'revoked']).default('created'),
          status: z.enum(['active', 'revoked']).optional(),
          limit: yesNo,
        }),
        req.query,
      );
      const conds: SQL[] = [];
      if (q.q) {
        const s = like(q.q.replace(/^@/, ''));
        conds.push(sql`(a.client_name ilike ${s} or a.client_id ilike ${s} or u.handle ilike ${s} or a.address ilike ${s})`);
      }
      if (q.status) conds.push(q.status === 'active' ? sql`a.revoked_at is null` : sql`a.revoked_at is not null`);
      if (q.limit) conds.push(q.limit === 'yes' ? sql`l.address is not null` : sql`l.address is null`);
      conds.push(...between(sql`a.created_at`, q.from, q.to));

      const list = await rows<Record<string, unknown> & { total: number }>(sql`
        select a.id, a.client_name, a.client_id, a.address, u.handle, u.id as user_id, a.created_at, a.last_used_at, a.revoked_at,
          l.per_trade::text as per_trade, l.daily::text as daily,
          count(*) over ()::int as total
        from agent_connections a
        left join users u on u.address = a.address
        left join agent_limits l on l.address = a.address
        ${whereOf(conds)}
        ${orderOf({ created: 'a.created_at', used: 'a.last_used_at', client: 'a.client_name', revoked: 'a.revoked_at' }, q.sort, q.dir, 'a.id')}
        ${limitOf(q)}`);
      return page(list, q);
    });

    // ------------------------------------------------------------ system health: indexers, queues, table sizes
    admin.get('/v1/admin/system', limits, async () => {
      const [cursors, queues, tables, recentErrors, events] = await Promise.all([
        rows(sql`select name, chain_id, last_block::text as last_block, updated_at from indexer_cursors order by name`),
        rows<Record<string, number>>(sql`
          select
            (select count(*)::int from push_outbox where attempts < ${MAX_ATTEMPTS}) as push_pending,
            (select count(*)::int from push_outbox where attempts >= ${MAX_ATTEMPTS}) as push_dead,
            (select count(*)::int from push_receipts) as push_receipts_waiting,
            (select count(*)::int from order_receipts where uid is null) as receipts_pending,
            (select count(*)::int from order_receipts where uid is null and last_error is not null) as receipts_failing,
            (select count(*)::int from xstock_orders where status = 'pending' and created_at < now() - interval '1 hour') as orders_stuck,
            (select count(*)::int from device_pairings where expires_at > now() and claimed_at is null) as pairings_open,
            (select count(*)::int from email_codes where expires_at > now()) as email_codes_open,
            pg_database_size(current_database())::bigint as db_bytes`),
        rows(sql`
          select relname as name, n_live_tup::bigint as rows, pg_total_relation_size(relid)::bigint as bytes
          from pg_stat_user_tables order by pg_total_relation_size(relid) desc limit 40`),
        rows(sql`
          select 'receipt' as kind, request_id as ref, last_error as error, updated_at as at from order_receipts where last_error is not null
          union all
          select 'push' as kind, key as ref, last_error as error, created_at as at from push_outbox where last_error is not null
          order by at desc limit 25`),
        rows<{ n: number; last: string | null }>(sql`
          select count(*) filter (where created_at > now() - interval '1 day')::int as n, max(block_time) as last from chain_events`),
      ]);
      return { cursors, queues: queues[0] ?? {}, tables, recentErrors, events: events[0] ?? { n: 0, last: null } };
    });
  });
}
