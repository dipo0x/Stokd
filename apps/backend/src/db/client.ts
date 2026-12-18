import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';

import { env } from '../env.js';
import * as schema from './schema.js';

const int = (name: string, fallback: number) => {
  const n = Number(process.env[name]);
  return Number.isInteger(n) && n >= 0 ? n : fallback;
};

/**
 * One pool per process (the API and the worker each have their own). Render's Postgres allows a limited number of
 * connections in all (see the plan), so keep `DB_POOL_MAX` x (API replicas + worker) well under it.
 *
 * Server-side limits are sent as startup parameters, so they hold for every connection in the pool:
 * - statement_timeout: a runaway query is cancelled instead of holding a connection (and its locks).
 * - idle_in_transaction_session_timeout: a transaction left open by a crashed handler is ended.
 * - lock_timeout: a request waits this long for a row lock, then fails fast instead of piling up.
 * Migrations use their own client without these (see migrate.ts).
 */
export const sqlClient = postgres(env.DATABASE_URL, {
  max: int('DB_POOL_MAX', 10),
  /** Seconds an unused connection stays open. */
  idle_timeout: 20,
  /** Seconds to wait for a new connection before failing the query. */
  connect_timeout: 10,
  /** Recycle every connection after 30 minutes (spreads load after failovers, drops server-side bloat). */
  max_lifetime: 60 * 30,
  connection: {
    application_name: `stokd-${process.env.STOKD_PROCESS ?? 'backend'}`,
    statement_timeout: int('DB_STATEMENT_TIMEOUT_MS', 15_000),
    idle_in_transaction_session_timeout: int('DB_IDLE_TX_TIMEOUT_MS', 30_000),
    lock_timeout: int('DB_LOCK_TIMEOUT_MS', 5_000),
  },
});
export const db = drizzle(sqlClient, { schema, casing: 'snake_case' });
export type Db = typeof db;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
export { schema };
