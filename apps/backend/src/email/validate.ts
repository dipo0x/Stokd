/**
 * Is this a real, deliverable email address? Three checks, cheapest first:
 *   1. shape (one @, sane characters, a dotted domain),
 *   2. not a throwaway inbox and not a typo of a big provider,
 *   3. a well-known provider, or a domain that actually accepts mail (it has MX records).
 * This runs on our server before the app asks Privy to send a code. It keeps junk out of the normal
 * flow; it is not a security boundary (Privy itself decides who may sign up).
 */
import { resolveMx, resolve4 } from 'node:dns/promises';

/** Providers real people use. Trusted without a DNS lookup. */
const PROVIDERS = new Set([
  'gmail.com', 'googlemail.com',
  'yahoo.com', 'yahoo.co.uk', 'yahoo.fr', 'yahoo.de', 'yahoo.ca', 'yahoo.in', 'yahoo.co.in', 'yahoo.com.br', 'ymail.com', 'rocketmail.com',
  'outlook.com', 'hotmail.com', 'hotmail.co.uk', 'live.com', 'msn.com',
  'icloud.com', 'me.com', 'mac.com',
  'proton.me', 'protonmail.com', 'pm.me',
  'aol.com', 'gmx.com', 'gmx.net', 'zoho.com', 'fastmail.com', 'hey.com', 'tutanota.com', 'tuta.com',
  // Privy's own domain, used by its dashboard test accounts.
  'privy.io',
]);

/** Throwaway inboxes. Not exhaustive; the MX check catches the rest of the nonsense. */
const DISPOSABLE = new Set([
  'mailinator.com', 'guerrillamail.com', 'guerrillamail.net', 'guerrillamail.org', 'guerrillamailblock.com', 'sharklasers.com',
  '10minutemail.com', '10minutemail.net', 'tempmail.com', 'temp-mail.org', 'temp-mail.io', 'tempmailo.com', 'tempinbox.com',
  'yopmail.com', 'yopmail.net', 'trashmail.com', 'trashmail.net', 'getnada.com', 'nada.email', 'dispostable.com', 'maildrop.cc',
  'throwawaymail.com', 'fakeinbox.com', 'mohmal.com', 'emailondeck.com', 'moakt.com', 'mintemail.com', 'spamgourmet.com',
  'mailnesia.com', 'burnermail.io', 'inboxkitten.com', 'mailcatch.com', 'mytemp.email', 'tmpmail.org', 'tmpmail.net',
  'discard.email', 'fakemail.net', 'getairmail.com', 'harakirimail.com', 'mailtemp.info', 'spambox.us', 'trbvm.com', 'dropmail.me',
  'emailfake.com', 'crazymailing.com', 'luxusmail.org', 'tempail.com', 'anonbox.net', 'owlymail.com', 'mail.tm', 'internxt.com',
]);

/** Common slips for the big providers. */
const TYPOS: Record<string, string> = {
  'gmial.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gmail.co': 'gmail.com', 'gmail.con': 'gmail.com', 'gamil.com': 'gmail.com',
  'gnail.com': 'gmail.com', 'gmaill.com': 'gmail.com', 'gmail.cm': 'gmail.com', 'gmail.om': 'gmail.com',
  'yaho.com': 'yahoo.com', 'yahooo.com': 'yahoo.com', 'yahoo.con': 'yahoo.com', 'yahoo.co': 'yahoo.com', 'yhoo.com': 'yahoo.com',
  'hotmial.com': 'hotmail.com', 'hotmai.com': 'hotmail.com', 'hotmail.con': 'hotmail.com', 'outlok.com': 'outlook.com', 'outlook.con': 'outlook.com',
  'iclould.com': 'icloud.com', 'icloud.con': 'icloud.com',
};

export type EmailCheck = { ok: true; email: string } | { ok: false; reason: string };

// Local part: letters, digits and the usual punctuation; no leading/trailing/double dots.
const LOCAL = /^(?!\.)(?!.*\.\.)[a-z0-9._%+'-]{1,64}(?<!\.)$/;
const DOMAIN = /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;

const verdicts = new Map<string, { at: number; ok: boolean }>();
const TTL = 60 * 60_000;

const withTimeout = <T>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('dns timeout')), ms))]);

/** True when the domain publishes mail servers (or, failing that, an address record, which mail falls back to). */
async function acceptsMail(domain: string): Promise<boolean> {
  const hit = verdicts.get(domain);
  if (hit && Date.now() - hit.at < TTL) return hit.ok;
  let ok = false;
  try {
    ok = (await withTimeout(resolveMx(domain), 3000)).some((r) => r.exchange && r.exchange !== '.');
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === 'ENODATA') {
      // No MX: mail falls back to the domain's A record.
      try {
        ok = (await withTimeout(resolve4(domain), 3000)).length > 0;
      } catch {
        ok = false;
      }
    } else if (code === 'ENOTFOUND') {
      ok = false;
    } else {
      // A resolver hiccup says nothing about the domain. Don't turn real people away for it.
      return true;
    }
  }
  // Bounded: random domains from callers must not grow this forever.
  if (verdicts.size >= 5_000) verdicts.clear();
  verdicts.set(domain, { at: Date.now(), ok });
  return ok;
}

export async function checkEmail(raw: string): Promise<EmailCheck> {
  const email = raw.trim().toLowerCase();
  const at = email.lastIndexOf('@');
  if (email.length > 254 || at < 1 || at !== email.indexOf('@')) return { ok: false, reason: 'Enter a valid email address.' };
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  if (!LOCAL.test(local) || !DOMAIN.test(domain)) return { ok: false, reason: 'Enter a valid email address.' };

  const typo = TYPOS[domain];
  if (typo) return { ok: false, reason: `Did you mean ${local}@${typo}?` };
  if (DISPOSABLE.has(domain)) return { ok: false, reason: 'Throwaway email addresses can’t be used. Use your real email.' };
  if (PROVIDERS.has(domain)) return { ok: true, email };
  if (!(await acceptsMail(domain))) return { ok: false, reason: `We couldn’t find a mail server for ${domain}. Check the spelling.` };
  return { ok: true, email };
}
