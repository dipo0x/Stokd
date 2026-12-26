/**
 * Tells the account owner, by push and by email, the moment something changes how their account is protected: a
 * new sign-in, a changed PIN, a new Solana delivery address, an AI app connected, the account locked. That is what
 * lets a person whose session was stolen notice within minutes instead of after their money moved. Alerts can't be
 * switched off in Settings (pushCategory has no category for them) and go out whatever the person's email choice.
 *
 * An alert never fails the action it reports: delivery happens after the response, and a failure is only logged.
 */
import { eq } from 'drizzle-orm';

import { db, schema } from '../db/client.js';
import { emailEnabled, emailOnce } from '../email/send.js';
import { securityAlert } from '../email/templates.js';
import { log as rootLog } from '../env.js';
import { notifyUsers } from '../push/expo.js';
import { countryName, type RequestMeta } from './device.js';

const log = rootLog.child({ mod: 'security-alert' });

export type AlertKind =
  | 'sign_in'
  | 'pin_changed'
  | 'pin_tries_reset'
  | 'solana_linked'
  | 'solana_changed'
  | 'agent_connected'
  | 'account_locked'
  | 'anti_phishing_set'
  | 'anti_phishing_removed'
  | 'session_stolen';

const LOCK_HINT = 'Not you? Lock your account in Settings, Security.';

/** The words of each alert: email title and sentence, and the push body. */
export function alertText(kind: AlertKind, where: string, detail?: string | null): { title: string; what: string; push: string } {
  const on = where ? ` on ${where}` : '';
  switch (kind) {
    case 'sign_in':
      return { title: 'New sign-in to your Stokd account', what: `Your Stokd account was signed in to${on}.`, push: `Signed in${on}. ${LOCK_HINT}` };
    case 'pin_changed':
      return { title: 'Your Stokd PIN was changed', what: `The PIN that opens Stokd was changed${on}.`, push: `Changed${on}. ${LOCK_HINT}` };
    case 'pin_tries_reset':
      return { title: 'Wrong PIN tries were cleared', what: `Wrong PIN tries on your account were cleared with Face ID${on}.`, push: `Cleared${on}. ${LOCK_HINT}` };
    case 'solana_linked':
      return {
        title: 'A Solana delivery address was added',
        what: `Stocks bought on Solana will now be delivered to ${detail ?? 'a new address'}. This was set${on}.`,
        push: `Set${on}. ${LOCK_HINT}`,
      };
    case 'solana_changed':
      return {
        title: 'Your Solana delivery address was changed',
        what: `Stocks bought on Solana will now be delivered to ${detail ?? 'a new address'}. This was changed${on}.`,
        push: `Changed${on}. ${LOCK_HINT}`,
      };
    case 'agent_connected':
      return {
        title: `${detail ?? 'An AI app'} was connected to Stokd`,
        what: `${detail ?? 'An AI app'} can now read your Stokd account. It was approved${on}. You can disconnect it on the Agents page.`,
        push: `Approved${on}. ${LOCK_HINT}`,
      };
    case 'account_locked':
      return {
        title: 'Your Stokd account was locked',
        what: `Every device was signed out and every connected AI app was cut off${on}. Sign in again with your wallet to carry on.`,
        push: 'Every device was signed out and every AI app was cut off.',
      };
    case 'anti_phishing_set':
      return {
        title: 'Your anti-phishing code was changed',
        what: `Emails from Stokd now show the code at the top of this email. It was changed${on}.`,
        push: `Changed${on}. ${LOCK_HINT}`,
      };
    case 'anti_phishing_removed':
      return {
        title: 'Your anti-phishing code was removed',
        what: `Emails from Stokd no longer show an anti-phishing code. It was removed${on}.`,
        push: `Removed${on}. ${LOCK_HINT}`,
      };
    case 'session_stolen':
      return {
        title: 'A Stokd session was signed out for your safety',
        what: 'A sign-in token for your account was used twice, which means it was copied. That session was signed out on every device that held it.',
        push: `A copied sign-in was signed out. ${LOCK_HINT}`,
      };
  }
}

/** "Chrome on Mac in Nigeria", "iPhone app", or "" when nothing is known. */
export function whereFrom(meta: RequestMeta | null): string {
  if (!meta) return '';
  const place = countryName(meta.country);
  return [meta.device, place ? `in ${place}` : null].filter(Boolean).join(' ');
}

async function deliver(address: string, kind: AlertKind, meta: RequestMeta | null, key: string, detail?: string | null) {
  const user = await db.query.users.findFirst({
    where: eq(schema.users.address, address.toLowerCase()),
    columns: { id: true, email: true, handle: true },
  });
  // No profile yet (the sign-in that creates one): nobody to tell, and nothing to protect yet.
  if (!user) return;
  const text = alertText(kind, whereFrom(meta), detail);
  await notifyUsers(`security:${kind}:${key}`, [user.id], { title: text.title, body: text.push, data: { kind: 'security', event: kind } });
  if (emailEnabled && user.email) {
    const mail = securityAlert(
      { handle: user.handle },
      { title: text.title, what: text.what, device: meta?.device ?? null, place: countryName(meta?.country ?? null), when: new Date() },
    );
    await emailOnce(user.email, mail, `security:${kind}:${key}`);
  }
}

/**
 * Sends the alert after the current request, never throwing. `key` makes it once-only (the sign-in's family id,
 * the PIN change's time): a retried request does not alert twice.
 */
export function alertAccount(address: string, kind: AlertKind, meta: RequestMeta | null, key: string, detail?: string | null): void {
  setImmediate(() => {
    deliver(address, kind, meta, key, detail).catch((err: unknown) => log.warn({ err, kind }, 'security alert failed'));
  });
}
