/**
 * Signs one wallet out everywhere: every refresh-token family is revoked (so its access tokens stop within the
 * minute the family check is cached) and the wallet's sign-out cutoff moves to now (so old 30-day tokens stop
 * too). For a stolen device or account, when the person can't sign out from the app themselves.
 *
 *   pnpm -C apps/backend exec tsx --env-file=.env scripts/revoke-sessions.ts 0xWALLET            # dry run
 *   pnpm -C apps/backend exec tsx --env-file=.env scripts/revoke-sessions.ts 0xWALLET --apply    # does it
 *
 * Uses DATABASE_URL from that .env: point it at production on purpose. Prints counts, never tokens.
 */
import { and, eq, isNull } from 'drizzle-orm';

const address = process.argv[2]?.toLowerCase();
const apply = process.argv.includes('--apply');
if (!address || !/^0x[0-9a-f]{40}$/.test(address)) {
  console.error('usage: revoke-sessions.ts 0xWALLET [--apply]');
  process.exit(1);
}

const { db, schema, sqlClient } = await import('../src/db/client.js');
const { revokeSessions } = await import('../src/auth/session.js');

const live = await db
  .selectDistinct({ familyId: schema.refreshTokens.familyId })
  .from(schema.refreshTokens)
  .where(and(eq(schema.refreshTokens.address, address), isNull(schema.refreshTokens.revokedAt)));
console.log(`${address}: ${live.length} signed-in device(s) with a refresh token`);

if (!apply) {
  console.log('dry run: add --apply to sign this wallet out everywhere');
} else {
  const cutoffStored = await revokeSessions(address);
  console.log(`revoked. ${cutoffStored ? 'Old 30-day tokens are cut off too.' : 'No profile row, so old 30-day tokens run to expiry.'}`);
}
await sqlClient.end();
