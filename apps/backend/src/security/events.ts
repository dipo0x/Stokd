/**
 * The account activity log (Settings > Security), the way an exchange keeps one: every sign-in, every sign-out
 * and every change to what protects the account, with the device and country it came from. The person reads it
 * to spot what they didn't do. Rows are append-only (a trigger refuses UPDATE), never hold a secret, and are kept
 * for about a year.
 */
import { and, desc, eq, lt } from 'drizzle-orm';

import { db, schema } from '../db/client.js';
import type { RequestMeta } from './device.js';

const { securityEvents } = schema;

export const SECURITY_EVENT_KINDS = [
  'sign_in',
  'signed_out_everywhere',
  'session_signed_out',
  'account_locked',
  'session_stolen',
  'pin_set',
  'pin_changed',
  'pin_tries_reset',
  'solana_linked',
  'solana_changed',
  'agent_connected',
  'agent_disconnected',
  'portfolio_private',
  'portfolio_public',
  'anti_phishing_set',
  'anti_phishing_removed',
] as const;
export type SecurityEventKind = (typeof SECURITY_EVENT_KINDS)[number];

/** How long entries are kept. */
export const RETENTION_DAYS = 400;
const DETAIL_MAX = 200;

/** Adds one entry for `address`. A database error is thrown: the action it records fails with it. */
export async function recordSecurityEvent(
  address: string,
  kind: SecurityEventKind,
  meta: RequestMeta | null,
  detail?: string | null,
): Promise<void> {
  const lower = address.toLowerCase();
  await db.insert(securityEvents).values({
    address: lower,
    kind,
    device: meta?.device ?? null,
    country: meta?.country ?? null,
    detail: detail ? detail.slice(0, DETAIL_MAX) : null,
  });
  // This wallet's old entries go with its sign-ins (cheap: one indexed range per sign-in).
  if (kind === 'sign_in') {
    const cutoff = new Date(Date.now() - RETENTION_DAYS * 24 * 3600 * 1000);
    await db.delete(securityEvents).where(and(eq(securityEvents.address, lower), lt(securityEvents.createdAt, cutoff)));
  }
}

export type SecurityEvent = {
  id: string;
  kind: string;
  device: string | null;
  country: string | null;
  detail: string | null;
  createdAt: string;
};

/** The newest entries for `address`, newest first; `before` pages back by time. */
export async function listSecurityEvents(address: string, limit: number, before?: Date): Promise<SecurityEvent[]> {
  const lower = address.toLowerCase();
  const rows = await db
    .select()
    .from(securityEvents)
    .where(and(eq(securityEvents.address, lower), before ? lt(securityEvents.createdAt, before) : undefined))
    .orderBy(desc(securityEvents.createdAt), desc(securityEvents.id))
    .limit(limit);
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    device: r.device,
    country: r.country,
    detail: r.detail,
    createdAt: r.createdAt.toISOString(),
  }));
}
