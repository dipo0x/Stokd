/**
 * "Your account was deleted": sent once, right after an erasure commits, to the address the account had.
 * Transactional (sent even to people who unsubscribed), never throws, and logs no address.
 */
import { createHash } from 'node:crypto';

import { env, log as rootLog } from '../env.js';
import { emailEnabled, emailOnce } from './send.js';
import { esc, type Mail } from './templates.js';

const log = rootLog.child({ mod: 'email' });

const C = { bg: '#0c0b0a', card: '#1a1917', line: '#2a2825', fg: '#edebe6', body: '#c9c5bc', mute: '#8f8b83', gold: '#d9d0ae' };
const FONT = `-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif`;

export function deletedMail(handle: string | null): Mail {
  const subject = 'Your Stokd account was deleted';
  const hi = handle ? `Hi @${handle},` : 'Hi,';
  const lines = [
    'Your Stokd account has been deleted, as you asked. Your profile, email address, sign-ins, devices, alerts and connected AI apps are gone from Stokd.',
    'Your wallet is not affected. It was always yours, and your shares and money in it stay where they are. Your recovery phrase still opens it in any wallet app.',
    'Squads and trades already on the Base blockchain are public records and cannot be removed by anyone.',
    'If you did not ask for this, reply to this email straight away.',
  ];
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark light"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:${C.bg}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.bg}"><tr><td align="center" style="padding:36px 16px 44px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px"><tr><td style="background:${C.card};border:1px solid ${C.line};border-radius:28px;padding:34px 28px 36px">
<div style="font:700 12px ${FONT};letter-spacing:0.16em;color:${C.gold};text-transform:uppercase">Stokd</div>
<h1 style="margin:14px 0 18px;font:800 26px/1.2 ${FONT};letter-spacing:-0.04em;color:${C.fg}">${esc(subject)}</h1>
<p style="margin:0 0 14px;font:400 15.5px/1.6 ${FONT};color:${C.body}">${esc(hi)}</p>
${lines.map((l) => `<p style="margin:0 0 14px;font:400 15.5px/1.6 ${FONT};color:${C.body}">${esc(l)}</p>`).join('\n')}
<p style="margin:22px 0 0;font:500 13px/1.5 ${FONT};color:${C.mute}">You will not get any more email from Stokd.</p>
</td></tr></table>
</td></tr></table>
</body></html>`;
  const text = [hi, '', ...lines.flatMap((l) => [l, '']), 'You will not get any more email from Stokd.', '', env.APP_URL].join('\n');
  return { subject, html, text };
}

/**
 * Sends the deletion notice. Call after the erase transaction commits, with the email the account had
 * (null: nothing to send). Never throws: the erasure already happened and must not look failed.
 */
export async function sendAccountDeletedEmail(email: string | null, handle: string | null = null): Promise<void> {
  if (!email || !emailEnabled) return;
  // Same address on the same day sends once, even if the confirm link is hit twice.
  const key = `account-deleted:${createHash('sha256').update(email.toLowerCase()).digest('hex').slice(0, 32)}:${new Date().toISOString().slice(0, 10)}`;
  try {
    await emailOnce(email, deletedMail(handle), key);
  } catch (err) {
    // Only the status part: Resend's error body can echo the address back.
    log.warn({ err: err instanceof Error ? err.message.split(':')[0]!.slice(0, 40) : 'error' }, 'account deleted email not sent');
  }
}
