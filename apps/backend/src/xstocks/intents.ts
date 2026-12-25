/**
 * Relay buys the server built (relay_intents). The buy routes remember each one for the signed-in user; the
 * "record my order" routes only accept a request id remembered for that same user, and take the mint and the
 * amount from here, not from the client. Rows past a week can't matter any more and are swept.
 */
import { and, eq, lt } from 'drizzle-orm';

import { db, schema } from '../db/client.js';
import { HttpError } from '../http.js';

const { relayIntents } = schema;
const KEEP_MS = 7 * 24 * 60 * 60 * 1000;

/** Remembers that `userId` was handed the Relay request `requestId` for `amountIn` USDC of `mint`. */
export async function rememberIntent(userId: string, requestId: string, mint: string, amountIn: string): Promise<void> {
  await db
    .insert(relayIntents)
    .values({ requestId: requestId.toLowerCase(), userId, mint, amountIn })
    .onConflictDoNothing();
  await db.delete(relayIntents).where(lt(relayIntents.createdAt, new Date(Date.now() - KEEP_MS)));
}

/**
 * The intent behind `requestId`, if this server built it for `userId`. Otherwise a 404 that says nothing about
 * whether the request exists for someone else.
 */
export async function intentFor(userId: string, requestId: string): Promise<{ mint: string; amountIn: string }> {
  const row = await db.query.relayIntents.findFirst({
    columns: { mint: true, amountIn: true },
    where: and(eq(relayIntents.requestId, requestId.toLowerCase()), eq(relayIntents.userId, userId)),
  });
  if (!row) throw new HttpError(404, 'unknown_order', 'This order was not started from your account');
  return row;
}
