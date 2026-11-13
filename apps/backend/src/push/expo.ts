/**
 * Expo push. The mobile app registers its Expo push token through
 * POST /v1/me/push-tokens; this module fans a message out to a set of users,
 * at most once per (dedupe key, user).
 */
import { inArray } from 'drizzle-orm';

import { db, schema } from '../db/client.js';
import { env } from '../env.js';

const ENDPOINT = 'https://exp.host/--/api/v2/push/send';
const BATCH = 100; // Expo's limit per request

export type PushMessage = { title: string; body: string; data?: Record<string, unknown> };

/**
 * Sends `message` to every device of every user in `userIds` that has not already
 * received a push with this `key`. Safe to call again when an event is re-indexed.
 */
export async function notifyUsers(key: string, userIds: string[], message: PushMessage) {
  if (userIds.length === 0) return;

  const fresh = await db
    .insert(schema.notificationsSent)
    .values(userIds.map((userId) => ({ key, userId })))
    .onConflictDoNothing()
    .returning({ userId: schema.notificationsSent.userId });
  if (fresh.length === 0) return;

  const tokens = await db
    .select({ token: schema.pushTokens.token })
    .from(schema.pushTokens)
    .where(
      inArray(
        schema.pushTokens.userId,
        fresh.map((f) => f.userId),
      ),
    );

  for (let i = 0; i < tokens.length; i += BATCH) {
    const chunk = tokens.slice(i, i + BATCH).map(({ token }) => ({ to: token, sound: 'default', ...message }));
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        ...(env.EXPO_ACCESS_TOKEN ? { authorization: `Bearer ${env.EXPO_ACCESS_TOKEN}` } : {}),
      },
      body: JSON.stringify(chunk),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Expo push failed: ${res.status} ${await res.text()}`);
    // TODO: read tickets, then receipts, and delete tokens that come back DeviceNotRegistered.
  }
}
