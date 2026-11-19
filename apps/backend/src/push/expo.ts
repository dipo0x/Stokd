/**
 * Expo push. The mobile app registers its Expo push token through POST /v1/me/push-tokens; this module
 * fans a message out to a set of users, delivered at most once per (dedupe key, user) when it works,
 * retried a few times when it doesn't.
 *
 * Flow for one (key, user):
 * 1. Skipped if `notifications_sent` already has it (delivered before).
 * 2. Claimed by inserting a `push_outbox` row (unique on key + user), so two callers never both send.
 *    A row that is already there means another sender has it, a retry is pending, or it gave up.
 * 3. Sent to every device of the user. Expo answers one ticket per device:
 *    - any `ok` ticket: delivered. The pair moves to `notifications_sent` and the outbox row goes.
 *    - `DeviceNotRegistered`: that push token is deleted (the app was uninstalled or the token rotated).
 *    - a transient failure (network, timeout, HTTP 429/5xx, MessageRateExceeded): the row stays and
 *      `retryPushes` (run by the worker and on every indexer pass) sends it again after a backoff, up to
 *      MAX_ATTEMPTS sends in all. After that, or after a permanent error, the row is kept as dead (so a
 *      re-indexed event cannot resend it) and swept after a week.
 *
 * Second stage: an `ok` ticket only means Expo accepted the push. Its id is kept in `push_receipts`, and
 * `checkReceipts` (run by the worker) asks Expo about it ~15 minutes later: a `DeviceNotRegistered`
 * receipt deletes that push token; any other error is logged.
 *
 * Preferences: each push kind belongs to a category (see `pushCategory`); a user who turned that
 * category off in Settings (users.push_squads / push_boosts) is skipped server side.
 *
 * Expo has no idempotency key: a send whose response is lost (timeout) is retried, so a device can very
 * rarely get the same push twice. That is preferred over losing it.
 */
import { and, eq, gte, inArray, lt, lte, sql } from 'drizzle-orm';

import { db, schema } from '../db/client.js';
import { env, log as rootLog } from '../env.js';

const log = rootLog.child({ mod: 'push' });

const ENDPOINT = 'https://exp.host/--/api/v2/push/send';
const RECEIPTS_ENDPOINT = 'https://exp.host/--/api/v2/push/getReceipts';
/** Expo has receipts ready ~15 min after the send and keeps them for ~24 h. */
const RECEIPT_DELAY_MS = 15 * 60_000;
const RECEIPT_KEEP_MS = 24 * 60 * 60_000;
/** Expo's limit of ids per getReceipts request. */
const RECEIPT_BATCH = 1000;
const BATCH = 100; // Expo's limit per request
/** Sends per (key, user) before giving up. */
export const MAX_ATTEMPTS = 3;
/** While a send is in flight the row is leased for this long; a sender that dies is retried after it. */
const LEASE_MS = 2 * 60_000;
/** Wait before retry n (n = failed sends so far): 1 min, then 4 min. */
const backoffMs = (failures: number) => 60_000 * 4 ** Math.max(0, failures - 1);
const DEAD_KEEP_MS = 7 * 24 * 60 * 60_000;
const RETRY_BATCH = 200;

const { pushOutbox, pushTokens, notificationsSent, pushReceipts, users } = schema;

export type PushMessage = { title: string; body: string; data?: Record<string, unknown> };

/**
 * Which Settings switch a push answers to, from its dedupe key:
 *   squad  squad:<id>:one-left|filled|refunded (indexer), squad_chat:… (squad chat),
 *          allowance:… (sponsored squads: funded, approval needed, approved / declined)
 *   boost  boost:<pool>:<squad>:unlocked (boost vesting)
 *   null   always sent: price alerts (alert:<id>) are switched on one by one by the person who set them.
 */
export type PushCategory = 'squad' | 'boost';
export function pushCategory(key: string): PushCategory | null {
  if (key.startsWith('boost:')) return 'boost';
  if (key.startsWith('squad:') || key.startsWith('squad_chat:') || key.startsWith('allowance:')) return 'squad';
  return null;
}

/** The users in `ids` who switched `category` off. */
async function optedOut(category: PushCategory | null, ids: string[]): Promise<Set<string>> {
  if (!category || ids.length === 0) return new Set();
  const column = category === 'squad' ? users.pushSquads : users.pushBoosts;
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(and(inArray(users.id, ids), eq(column, false)));
  return new Set(rows.map((r) => r.id));
}

type Job = typeof pushOutbox.$inferSelect;
type Outcome = 'ok' | 'transient' | 'permanent';
type Ticket = { id?: string; status?: string; message?: string; details?: { error?: string } };

/**
 * Sends `message` to every device of every user in `userIds` that has not already received a push with
 * this `key`. Safe to call again when an event is re-indexed. Send failures do not throw (they are
 * queued for retry); a database error does.
 */
export async function notifyUsers(key: string, userIds: string[], message: PushMessage) {
  const ids = [...new Set(userIds)];
  if (ids.length === 0) return;

  const delivered = await db
    .select({ userId: notificationsSent.userId })
    .from(notificationsSent)
    .where(and(eq(notificationsSent.key, key), inArray(notificationsSent.userId, ids)));
  const done = new Set(delivered.map((d) => d.userId));
  const off = await optedOut(pushCategory(key), ids);
  const todo = ids.filter((id) => !done.has(id) && !off.has(id));
  if (todo.length === 0) return;

  const lease = new Date(Date.now() + LEASE_MS);
  const claimed = await db
    .insert(pushOutbox)
    .values(todo.map((userId) => ({ key, userId, title: message.title, body: message.body, data: message.data ?? null, nextAttemptAt: lease })))
    .onConflictDoNothing()
    .returning();
  await deliver(claimed);
}

/**
 * Sends the pushes whose retry is due. Each row is leased first (FOR UPDATE SKIP LOCKED), so the
 * worker's job and the indexer can both call this without sending anything twice. Also sweeps dead
 * rows older than a week. Returns how many were retried.
 */
export async function retryPushes(): Promise<number> {
  const now = new Date();
  const due = db
    .select({ key: pushOutbox.key, userId: pushOutbox.userId })
    .from(pushOutbox)
    .where(and(lt(pushOutbox.attempts, MAX_ATTEMPTS), lte(pushOutbox.nextAttemptAt, now)))
    .orderBy(pushOutbox.nextAttemptAt)
    .limit(RETRY_BATCH)
    .for('update', { skipLocked: true });
  const jobs = await db
    .update(pushOutbox)
    .set({ nextAttemptAt: new Date(now.getTime() + LEASE_MS) })
    .where(sql`(${pushOutbox.key}, ${pushOutbox.userId}) in ${due}`)
    .returning();
  if (jobs.length > 0) await deliver(jobs);

  await db.delete(pushOutbox).where(and(gte(pushOutbox.attempts, MAX_ATTEMPTS), lt(pushOutbox.createdAt, new Date(now.getTime() - DEAD_KEEP_MS))));
  return jobs.length;
}

/** One POST to Expo. Returns one outcome per message, in order, plus a short reason for failures. */
async function post(messages: object[]): Promise<{ outcomes: Outcome[]; errors: (string | null)[]; ticketIds: (string | null)[] }> {
  const all = (outcome: Outcome, reason: string) => ({
    outcomes: messages.map(() => outcome),
    errors: messages.map(() => reason),
    ticketIds: messages.map(() => null),
  });
  let res: Response;
  try {
    res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        ...(env.EXPO_ACCESS_TOKEN ? { authorization: `Bearer ${env.EXPO_ACCESS_TOKEN}` } : {}),
      },
      body: JSON.stringify(messages),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    return all('transient', err instanceof Error ? err.name : 'network');
  }
  if (!res.ok) {
    // The body is cut short so device tokens it may echo back don't end up in the logs or the table.
    const reason = `HTTP ${res.status} ${(await res.text().catch(() => '')).slice(0, 120)}`;
    return all(res.status === 429 || res.status >= 500 ? 'transient' : 'permanent', reason);
  }
  const json = (await res.json().catch(() => null)) as { data?: Ticket[] } | null;
  const tickets = Array.isArray(json?.data) ? json.data : [];
  const outcomes: Outcome[] = [];
  const errors: (string | null)[] = [];
  const ticketIds: (string | null)[] = [];
  messages.forEach((_, i) => {
    const t = tickets[i];
    ticketIds.push(t?.status === 'ok' && typeof t.id === 'string' ? t.id : null);
    if (t?.status === 'ok') {
      outcomes.push('ok');
      errors.push(null);
    } else if (!t) {
      outcomes.push('transient');
      errors.push('no ticket');
    } else {
      const code = t.details?.error ?? 'error';
      outcomes.push(code === 'MessageRateExceeded' ? 'transient' : 'permanent');
      errors.push(code);
    }
  });
  return { outcomes, errors, ticketIds };
}

/** Sends claimed jobs and records each one's result. */
async function deliver(jobs: Job[]) {
  if (jobs.length === 0) return;
  const tokens = await db
    .select({ token: pushTokens.token, userId: pushTokens.userId })
    .from(pushTokens)
    .where(inArray(pushTokens.userId, [...new Set(jobs.map((j) => j.userId))]));
  const byUser = new Map<string, string[]>();
  for (const t of tokens) byUser.set(t.userId, [...(byUser.get(t.userId) ?? []), t.token]);

  const sends = jobs.flatMap((job, j) => (byUser.get(job.userId) ?? []).map((to) => ({ j, to })));
  const results = jobs.map(() => ({ outcomes: [] as Outcome[], error: null as string | null }));
  const deadTokens: string[] = [];
  const receipts: (typeof pushReceipts.$inferInsert)[] = [];

  for (let i = 0; i < sends.length; i += BATCH) {
    const chunk = sends.slice(i, i + BATCH);
    const messages = chunk.map(({ j, to }) => {
      const job = jobs[j]!;
      return { to, sound: 'default', title: job.title, body: job.body, ...(job.data ? { data: job.data } : {}) };
    });
    const { outcomes, errors, ticketIds } = await post(messages);
    chunk.forEach(({ j, to }, k) => {
      results[j]!.outcomes.push(outcomes[k]!);
      const ticketId = ticketIds[k];
      if (ticketId) receipts.push({ ticketId, token: to, userId: jobs[j]!.userId, pushKey: jobs[j]!.key });
      if (errors[k]) results[j]!.error = errors[k]!;
      if (errors[k] === 'DeviceNotRegistered') deadTokens.push(to);
    });
  }

  if (deadTokens.length > 0) {
    await db.delete(pushTokens).where(inArray(pushTokens.token, deadTokens));
    log.info({ count: deadTokens.length }, 'removed push tokens Expo no longer knows');
  }
  // Kept for the receipt check; losing these only means those tokens aren't pruned, so it never fails the send.
  for (let i = 0; i < receipts.length; i += 500) {
    await db
      .insert(pushReceipts)
      .values(receipts.slice(i, i + 500))
      .onConflictDoNothing()
      .catch((err) => log.warn({ err }, 'could not store push tickets for the receipt check'));
  }

  const now = Date.now();
  for (const [j, job] of jobs.entries()) {
    const { outcomes, error } = results[j]!;
    const where = and(eq(pushOutbox.key, job.key), eq(pushOutbox.userId, job.userId));
    if (outcomes.length === 0) {
      // No devices registered: nothing to deliver, nothing to retry.
      await db.delete(pushOutbox).where(where);
    } else if (outcomes.includes('ok')) {
      await db.transaction(async (tx) => {
        await tx.insert(notificationsSent).values({ key: job.key, userId: job.userId }).onConflictDoNothing();
        await tx.delete(pushOutbox).where(where);
      });
    } else {
      const failures = job.attempts + 1;
      const retry = outcomes.includes('transient') && failures < MAX_ATTEMPTS;
      await db
        .update(pushOutbox)
        .set({
          attempts: retry ? failures : MAX_ATTEMPTS,
          nextAttemptAt: new Date(retry ? now + backoffMs(failures) : now),
          lastError: error?.slice(0, 200) ?? null,
        })
        .where(where);
      if (!retry) log.warn({ key: job.key, userId: job.userId, attempts: failures, error }, 'push not delivered; giving up');
    }
  }
}

/**
 * Second stage: asks Expo for the receipts of tickets sent at least ~15 minutes ago (up to 1000 per
 * request), deletes push tokens whose receipt says DeviceNotRegistered, logs other delivery errors, and
 * drops every ticket that got its answer. Tickets with no receipt yet are asked about again next run
 * and swept after a day (Expo no longer has them then). Run by the worker. Returns receipts read.
 */
export async function checkReceipts(maxBatches = 5): Promise<number> {
  await db.delete(pushReceipts).where(lt(pushReceipts.createdAt, new Date(Date.now() - RECEIPT_KEEP_MS)));
  let read = 0;
  let after = new Date(0);
  for (let batch = 0; batch < maxBatches; batch++) {
    const rows = await db
      .select()
      .from(pushReceipts)
      .where(and(lte(pushReceipts.createdAt, new Date(Date.now() - RECEIPT_DELAY_MS)), gte(pushReceipts.createdAt, after)))
      .orderBy(pushReceipts.createdAt)
      .limit(RECEIPT_BATCH);
    if (rows.length === 0) break;

    let res: Response;
    try {
      res = await fetch(RECEIPTS_ENDPOINT, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
          ...(env.EXPO_ACCESS_TOKEN ? { authorization: `Bearer ${env.EXPO_ACCESS_TOKEN}` } : {}),
        },
        body: JSON.stringify({ ids: rows.map((r) => r.ticketId) }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      log.warn({ err: err instanceof Error ? err.name : 'network' }, 'push receipts: Expo did not answer; next run retries');
      break;
    }
    if (!res.ok) {
      log.warn({ status: res.status }, 'push receipts: Expo refused the request; next run retries');
      break;
    }
    const json = (await res.json().catch(() => null)) as { data?: Record<string, Ticket> } | null;
    const byId = json?.data ?? {};

    const answered: string[] = [];
    const deadTokens = new Set<string>();
    for (const row of rows) {
      const receipt = byId[row.ticketId];
      if (!receipt) continue; // not ready yet
      answered.push(row.ticketId);
      if (receipt.status === 'ok') continue;
      const error = receipt.details?.error ?? 'error';
      if (error === 'DeviceNotRegistered') deadTokens.add(row.token);
      else log.error({ error, key: row.pushKey, userId: row.userId, message: receipt.message?.slice(0, 160) }, 'push receipt: not delivered');
    }
    if (deadTokens.size > 0) {
      await db.delete(pushTokens).where(inArray(pushTokens.token, [...deadTokens]));
      log.info({ count: deadTokens.size }, 'push receipts: removed tokens Expo no longer knows');
    }
    if (answered.length > 0) await db.delete(pushReceipts).where(inArray(pushReceipts.ticketId, answered));
    read += answered.length;

    if (rows.length < RECEIPT_BATCH) break;
    // Next page: rows after the last one looked at (answered ones are gone; unanswered ones are skipped).
    after = new Date(rows.at(-1)!.createdAt.getTime() + 1);
  }
  return read;
}
