import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';

/**
 * Migrations get their own single connection: no statement timeout (an index build may take a while),
 * but a short lock timeout, so a migration that cannot get its lock fails at once instead of queueing
 * behind live traffic and blocking every query after it. Re-run it when the database is quieter.
 *
 * Least privilege: with MIGRATION_DATABASE_URL set (the schema owner), migrations use it and the app's own
 * DATABASE_URL can be a role that only reads and writes rows (scripts/db-app-role.sql), so a query the app is
 * tricked into running can't drop, alter or truncate anything. Unset, migrations use DATABASE_URL as before.
 */
const url = process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');

const sqlClient = postgres(url, {
  max: 1,
  connect_timeout: 10,
  onnotice: () => {},
  connection: { application_name: 'stokd-migrate', statement_timeout: 0, lock_timeout: 5_000 },
});

await migrate(drizzle(sqlClient), { migrationsFolder: 'drizzle' });
console.log('migrations applied');
await sqlClient.end();
