import { sqlClient } from './db/client.js';
import { env } from './env.js';
import { buildServer } from './server.js';

const app = await buildServer();

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    await app.close();
    await sqlClient.end();
    process.exit(0);
  });
}

await app.listen({ port: env.PORT, host: env.HOST });
