/**
 * Reads the email Privy verified for a wallet, so we never trust an address typed into the app.
 * Needs PRIVY_APP_ID and PRIVY_APP_SECRET; without them it does nothing.
 */
import { eq } from 'drizzle-orm';
import type { Logger } from 'pino';

import { db, schema } from '../db/client.js';
import { env } from '../env.js';

type LinkedAccount = { type: string; address?: string; email?: string };

export async function syncEmail(address: string, log: Pick<Logger, 'warn'>) {
  if (!env.PRIVY_APP_ID || !env.PRIVY_APP_SECRET) return;
  try {
    const res = await fetch('https://api.privy.io/v1/users/wallet/address', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'privy-app-id': env.PRIVY_APP_ID,
        authorization: `Basic ${Buffer.from(`${env.PRIVY_APP_ID}:${env.PRIVY_APP_SECRET}`).toString('base64')}`,
      },
      body: JSON.stringify({ address }),
      signal: AbortSignal.timeout(8_000),
    });
    if (res.status === 404) return; // wallet has no Privy user (shouldn't happen)
    if (!res.ok) throw new Error(`Privy ${res.status}`);
    const body = (await res.json()) as { linked_accounts?: LinkedAccount[] };
    const mail = body.linked_accounts?.find((a) => a.type === 'email');
    const email = (mail?.address ?? mail?.email)?.trim().toLowerCase();
    if (!email) return;
    await db.update(schema.users).set({ email }).where(eq(schema.users.address, address.toLowerCase()));
  } catch (err) {
    log.warn({ err }, 'could not sync email from Privy');
  }
}
