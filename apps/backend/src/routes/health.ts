/**
 * GET /v1/health: is Stokd up? One check per dependency, each pass / warn / fail / off, read by the
 * public status page every two minutes. Built at most every 20 seconds and shared, so the page can't
 * be used to hammer the database or the RPCs. Critical checks failing make the route answer 503.
 */
import { eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';

import { cachePing, shared } from '../cache.js';

// A short in-process memo, not the shared cache: that one serves stale answers on failure, which a status page must never do.
let last: { at: number; report: Promise<Awaited<ReturnType<typeof build>>> } | null = null;
// The newest report that actually finished, for the front page to show while the next one is still running.
let finished: Awaited<ReturnType<typeof build>> | null = null;
function fresh() {
  if (!last || Date.now() - last.at > 20_000) {
    const report = build();
    last = { at: Date.now(), report };
    report.then((r) => (finished = r)).catch(() => {});
  }
  return last.report;
}
import { publicClient } from '../chain/client.js';
import { marketClient } from '../chain/market.js';
import { db, schema } from '../db/client.js';
import { env } from '../env.js';
import { dexMarkets } from '../market/dex.js';
import { buildStockList, STOCKS_KEY, STOCKS_TTL } from './squads.js';

type Status = 'pass' | 'warn' | 'fail' | 'off';
type Check = { id: string; name: string; about: string; status: Status; value: string; critical: boolean };

const CURSOR = 'stokd-core';

async function timed<T>(run: () => Promise<T>, ms = 6000): Promise<{ value: T; ms: number }> {
  const start = Date.now();
  const value = await Promise.race([run(), new Promise<never>((_, no) => setTimeout(() => no(new Error('timed out')), ms))]);
  return { value, ms: Date.now() - start };
}

const ago = (ms: number) => (ms < 90_000 ? `${Math.round(ms / 1000)}s ago` : ms < 5_400_000 ? `${Math.round(ms / 60_000)} min ago` : `${Math.round(ms / 3_600_000)} h ago`);
// Public page: say what kind of failure it was, never the raw message (hosts, IPs, RPC URLs with keys).
const err = (e: unknown) => (e instanceof Error && /timed out|timeout/i.test(e.message) ? 'timed out' : 'no answer');

async function database(): Promise<Check> {
  const base = { id: 'database', name: 'Database', about: 'Postgres answers a query. Critical: profiles, squads and sessions live here.', critical: true };
  try {
    const { ms } = await timed(() => db.execute(sql`select 1`));
    return { ...base, status: ms > 1500 ? 'warn' : 'pass', value: `${ms} ms` };
  } catch (e) {
    return { ...base, status: 'fail', value: err(e) };
  }
}

async function cache(): Promise<Check> {
  const base = { id: 'cache', name: 'Cache', about: 'Redis answers a ping. Prices, charts and the stock list are shared through it.', critical: false };
  const r = await cachePing();
  if (!r) return { ...base, status: 'off', value: 'Not set up: each server caches in memory' };
  return { ...base, status: r.ok ? (r.ms > 500 ? 'warn' : 'pass') : 'warn', value: r.ok ? `${r.ms} ms` : 'Not answering; serving from source' };
}

async function indexer(): Promise<Check> {
  const base = {
    id: 'indexer',
    name: 'Squad indexer',
    about: 'Time since the worker last read the squad contracts. Critical: warn past 4 minutes, fail past 10.',
    critical: true,
  };
  if (!env.SQUAD_ADDRESS) return { ...base, critical: false, status: 'off', value: 'No squad contract configured' };
  try {
    const [row, head] = await Promise.all([
      db.query.indexerCursors.findFirst({ where: eq(schema.indexerCursors.name, CURSOR) }),
      timed(() => publicClient.getBlockNumber()),
    ]);
    if (!row) return { ...base, status: 'warn', value: 'Has not run yet' };
    const age = Date.now() - row.updatedAt.getTime();
    const behind = head.value - row.lastBlock;
    const status: Status = age > 10 * 60_000 ? 'fail' : age > 4 * 60_000 ? 'warn' : 'pass';
    return { ...base, status, value: `${ago(age)} · ${behind > 0n ? `${behind} blocks behind` : 'at the head'}` };
  } catch (e) {
    return { ...base, status: 'fail', value: err(e) };
  }
}

async function rpc(id: string, name: string, about: string, client: typeof publicClient | typeof marketClient): Promise<Check> {
  const base = { id, name, about, critical: false };
  try {
    const { value, ms } = await timed(() => client.getBlockNumber());
    return { ...base, status: ms > 2000 ? 'warn' : 'pass', value: `block ${value.toLocaleString('en-US')} · ${ms} ms` };
  } catch (e) {
    return { ...base, status: 'fail', value: err(e) };
  }
}

async function prices(): Promise<Check> {
  const base = { id: 'prices', name: 'Price feeds', about: 'Chainlink prices for the listed stocks. They pause while the US market is closed.', critical: false };
  try {
    const { value } = await timed(() => shared(STOCKS_KEY, STOCKS_TTL, buildStockList), 15_000);
    const priced = value.stocks.filter((s) => s.price && s.chain === 'base');
    const newest = priced.reduce((m, s) => Math.max(m, new Date(s.price!.updatedAt).getTime()), 0);
    if (priced.length === 0) return { ...base, status: 'fail', value: `0 of ${value.stocks.length} stocks priced` };
    return { ...base, status: 'pass', value: `${priced.length} of ${value.stocks.length} priced · newest ${ago(Date.now() - newest)}` };
  } catch (e) {
    return { ...base, status: 'fail', value: err(e) };
  }
}

async function pools(): Promise<Check> {
  const base = { id: 'pools', name: 'Base pools', about: 'Where each stock can be bought on Base. Buying and live prices need it.', critical: false };
  try {
    const { value, ms } = await timed(() => dexMarkets(), 12_000);
    const n = Object.keys(value).length;
    return { ...base, status: n === 0 ? 'warn' : 'pass', value: `${n} stocks tradable · ${ms} ms` };
  } catch (e) {
    return { ...base, status: 'fail', value: err(e) };
  }
}

function configured(id: string, name: string, about: string, on: boolean, offNote: string): Check {
  return { id, name, about, critical: false, status: on ? 'pass' : 'off', value: on ? 'Switched on' : offNote };
}

async function build() {
  const checks = await Promise.all([
    database(),
    indexer(),
    cache(),
    rpc('squad-rpc', env.SQUAD_CHAIN_ID === 8453 ? 'Base RPC' : 'Base Sepolia RPC', 'eth_blockNumber on the chain the squads run on.', publicClient),
    rpc('market-rpc', 'Base market RPC', 'eth_blockNumber on Base mainnet, where prices and pools are read.', marketClient),
    prices(),
    pools(),
    Promise.resolve(configured('ask', 'Ask Stokd', 'The AI that proposes mixes and answers in squad chats.', !!env.ANTHROPIC_API_KEY, 'Not switched on yet')),
    Promise.resolve(configured('email', 'Email', 'Sign-in codes and statements.', !!env.RESEND_API_KEY, 'Not switched on')),
    Promise.resolve(configured('topups', 'Card and bank top-ups', 'Adding money from a card or bank.', !!(env.ONRAMPER_API_KEY && env.ONRAMPER_SIGNING_KEY), 'Not switched on')),
  ]);
  const down = checks.some((c) => c.critical && c.status === 'fail');
  const degraded = checks.some((c) => c.status === 'fail' || c.status === 'warn');
  return {
    status: down ? 'down' : degraded ? 'degraded' : 'up',
    checkedAt: new Date().toISOString(),
    chainId: env.SQUAD_CHAIN_ID,
    checks,
  } as const;
}

/**
 * The overall state for the API's front page. Shares the 20-second report above (so the page can't be used to
 * hammer anything) and waits for it only briefly: `unknown` rather than a slow page or a made-up "up".
 */
export async function healthSummary(waitMs = 2000): Promise<{ status: 'up' | 'degraded' | 'down' | 'unknown'; checkedAt: string | null }> {
  const now = await Promise.race([fresh(), new Promise<null>((done) => setTimeout(() => done(null), waitMs).unref?.())]).catch(() => null);
  // Still running: the last finished report, if it is recent enough to mean something (the page says how old it is).
  const report = now ?? (finished && Date.now() - new Date(finished.checkedAt).getTime() < 10 * 60_000 ? finished : null);
  return report ? { status: report.status, checkedAt: report.checkedAt } : { status: 'unknown', checkedAt: null };
}

export async function healthRoutes(app: FastifyInstance) {
  app.get('/v1/health', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (_req, reply) => {
    const report = await fresh();
    if (report.status === 'down') reply.code(503);
    reply.header('cache-control', 'no-store');
    return report;
  });
}
