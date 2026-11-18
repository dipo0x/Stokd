import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';

/**
 * Migrations get their own single connection: no statement timeout (an index build may take a while),
 * but a short lock timeout, so a migration that cannot get its lock fails at once instead of queueing
 * behind live traffic and blocking every query after it. Re-run it when the database is quieter.
 */
const url = process.env.DATABASE_URL;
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
