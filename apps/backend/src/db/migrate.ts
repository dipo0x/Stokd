import { migrate } from 'drizzle-orm/postgres-js/migrator';

import { db, sqlClient } from './client.js';

await migrate(db, { migrationsFolder: 'drizzle' });
console.log('migrations applied');
await sqlClient.end();
