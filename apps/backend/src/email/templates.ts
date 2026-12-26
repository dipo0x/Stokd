/**
 * Email templates. One branded layout, then one small function per email that returns
 * { subject, html, text }. Table layout with inline styles because that is what mail clients
 * render reliably; colours match the app (warm black, gold).
 */
import { env } from '../env.js';
import { formatUsdc } from '../money.js';

export type Mail = { subject: string; html: string; text: string };

const C = { bg: '#0c0b0a', card: '#1a1917', line: '#2a2825', fg: '#edebe6', mute: '#8f8b83', gold: '#d9d0ae', up: '#2fd574', down: '#ff4d4f' };
const FONT = `-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif`;

export const esc = (v: string) =>
  v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** "$1,234.56" from USDC base units, exactly (no float rounding). */
export const usd = (baseUnits: string | bigint) => formatUsdc(baseUnits);

type Layout = { preheader: string; title: string; body: string; cta?: { label: string; url: string }; unsubscribeUrl?: string };

function layout({ preheader, title, body, cta, unsubscribeUrl }: Layout) {
  const button = cta
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:28px 0 4px"><tr><td style="border-radius:24px;background:${C.gold}"><a href="${esc(cta.url)}" style="display:inline-block;padding:14px 28px;font:700 15px ${FONT};color:#14120e;text-decoration:none;border-radius:24px">${esc(cta.label)}</a></td></tr></table>`
    : '';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark light"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:${C.bg}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${C.bg}">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.bg}"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px">
<tr><td style="padding:0 4px 22px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td width="22" height="22" style="background:${C.gold};border-radius:7px;font-size:0;line-height:0">&nbsp;</td>
<td style="padding-left:10px;font:800 20px ${FONT};letter-spacing:-0.04em;color:${C.fg}">Stokd</td></tr></table></td></tr>
<tr><td style="background:${C.card};border:1px solid ${C.line};border-radius:22px;padding:30px 28px">
<h1 style="margin:0 0 14px;font:800 26px/1.15 ${FONT};letter-spacing:-0.04em;color:${C.fg}">${esc(title)}</h1>
<div style="font:400 15.5px/1.6 ${FONT};color:${C.fg}">${body}</div>${button}
</td></tr>
<tr><td style="padding:22px 6px 0;font:400 12px/1.6 ${FONT};color:${C.mute}">
Tokenized stocks track a company's price. They give no ownership or voting rights in the company. Nothing here is investment advice.
${unsubscribeUrl ? `<br><br><a href="${esc(unsubscribeUrl)}" style="color:${C.mute}">Unsubscribe from Stokd emails</a>` : ''}
</td></tr></table></td></tr></table></body></html>`;
}

const p = (t: string) => `<p style="margin:0 0 14px;color:${C.fg}">${t}</p>`;
const dim = (t: string) => `<span style="color:${C.mute}">${t}</span>`;
function facts(rows: [string, string][]) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0 6px;border-top:1px solid ${C.line}">${rows
    .map(
      ([k, v]) =>
        `<tr><td style="padding:12px 0;border-bottom:1px solid ${C.line};font:400 14px ${FONT};color:${C.mute}">${esc(k)}</td><td align="right" style="padding:12px 0;border-bottom:1px solid ${C.line};font:700 14px ${FONT};color:${C.fg}">${esc(v)}</td></tr>`,
    )
    .join('')}</table>`;
}

const squadUrl = (id: string) => `${env.APP_URL}/s/${encodeURIComponent(id)}`;
const txUrl = (hash: string, chainId = 8453) =>
  `${chainId === 84532 ? 'https://sepolia.basescan.org' : 'https://basescan.org'}/tx/${hash}`;
const plain = (...parts: (string | undefined)[]) => parts.filter(Boolean).join('\n\n');
const unsubText = (u?: string) => (u ? `Unsubscribe: ${u}` : undefined);
const DISCLAIMER = `Tokenized stocks track a company's price. They give no ownership or voting rights. Not investment advice.`;

export type Ctx = { handle?: string | null; unsubscribeUrl?: string };
const hi = (c: Ctx) => (c.handle ? `Hi @${esc(c.handle)},` : 'Hi,');

export function squadOneLeft(c: Ctx, d: { squadId: string; symbol: string; seatPrice: string }): Mail {
  const title = `One seat left in the ${d.symbol} squad`;
  return {
    subject: title,
    html: layout({
      preheader: 'One more person and the buy goes through.',
      title,
      unsubscribeUrl: c.unsubscribeUrl,
      body: p(hi(c)) + p(`Your ${esc(d.symbol)} squad is one seat from buying. Seats are ${esc(usd(d.seatPrice))} each. Share the link to fill it.`),
      cta: { label: 'Open the squad', url: squadUrl(d.squadId) },
    }),
    text: plain(`${title}`, `Your ${d.symbol} squad is one seat from buying. Seats are ${usd(d.seatPrice)} each.`, squadUrl(d.squadId), DISCLAIMER, unsubText(c.unsubscribeUrl)),
  };
}

export function squadFilled(c: Ctx, d: { squadId: string; symbol: string; seats: number; spent: string; txHash?: string | null }): Mail {
  const title = `Your ${d.symbol} squad filled`;
  return {
    subject: title,
    html: layout({
      preheader: 'The buy went through. Your shares are in your wallet.',
      title,
      unsubscribeUrl: c.unsubscribeUrl,
      body:
        p(hi(c)) +
        p('The squad filled and the purchase went through. Each member’s shares were sent to their own wallet.') +
        facts([['Stock', d.symbol], ['Seats', String(d.seats)], ['Bought together', usd(d.spent)]]) +
        (d.txHash ? p(`<a href="${esc(txUrl(d.txHash))}" style="color:${C.gold}">View the transaction on Base</a>`) : ''),
      cta: { label: 'See your portfolio', url: `${env.APP_URL}/portfolio` },
    }),
    text: plain(title, `The buy went through. Stock ${d.symbol}, ${d.seats} seats, ${usd(d.spent)} bought together.`, d.txHash ? txUrl(d.txHash) : undefined, DISCLAIMER, unsubText(c.unsubscribeUrl)),
  };
}

export function squadRefunded(c: Ctx, d: { squadId: string; symbol: string; seatPrice: string }): Mail {
  const title = `Your ${d.symbol} squad didn’t fill`;
  return {
    subject: `${title}: you were refunded`,
    html: layout({
      preheader: 'Your seat money is back in your wallet.',
      title,
      unsubscribeUrl: c.unsubscribeUrl,
      body: p(hi(c)) + p(`The deadline passed before every seat was taken, so nothing was bought. Your ${esc(usd(d.seatPrice))} seat payment was refunded to your wallet.`) + p(dim('No fee was charged for the refund.')),
      cta: { label: 'Start another squad', url: `${env.APP_URL}/squads` },
    }),
    text: plain(title, `Nothing was bought. Your ${usd(d.seatPrice)} seat payment was refunded to your wallet.`, DISCLAIMER, unsubText(c.unsubscribeUrl)),
  };
}

export function receipt(c: Ctx, d: { kind: 'buy' | 'sell'; symbol: string; amountUsdc?: string; shares?: string; txHash: string; chainId?: number }): Mail {
  const verb = d.kind === 'buy' ? 'Bought' : 'Sold';
  const title = `${verb} ${d.symbol}`;
  const rows: [string, string][] = [['Stock', d.symbol]];
  if (d.shares) rows.push(['Shares', d.shares]);
  if (d.amountUsdc) rows.push([d.kind === 'buy' ? 'Paid' : 'Received', usd(d.amountUsdc)]);
  rows.push(['Network', d.chainId === 84532 ? 'Base Sepolia' : 'Base']);
  return {
    subject: `Receipt: ${title}`,
    html: layout({
      preheader: `Your ${d.symbol} ${d.kind} is confirmed on Base.`,
      title,
      unsubscribeUrl: c.unsubscribeUrl,
      body: p(hi(c)) + p('Your transaction is confirmed on Base.') + facts(rows),
      cta: { label: 'View on Basescan', url: txUrl(d.txHash, d.chainId) },
    }),
    text: plain(`${title}`, rows.map(([k, v]) => `${k}: ${v}`).join('\n'), txUrl(d.txHash, d.chainId), DISCLAIMER, unsubText(c.unsubscribeUrl)),
  };
}

export function weeklyDigest(
  c: Ctx,
  d: { value: string; changePct: number | null; openSquads: { squadId: string; symbol: string; seatsTaken: number; seats: number }[] },
): Mail {
  const change = d.changePct == null ? '' : `${d.changePct >= 0 ? '+' : ''}${d.changePct.toFixed(2)}% this week`;
  const colour = d.changePct == null ? C.mute : d.changePct >= 0 ? C.up : C.down;
  const squads = d.openSquads.length
    ? facts(d.openSquads.map((s) => [`${s.symbol} squad`, `${s.seatsTaken}/${s.seats} seats`]))
    : p(dim('You have no squads filling right now.'));
  return {
    subject: 'Your week on Stokd',
    html: layout({
      preheader: change ? `Portfolio ${usd(d.value)}, ${change}` : `Portfolio ${usd(d.value)}`,
      title: 'Your week on Stokd',
      unsubscribeUrl: c.unsubscribeUrl,
      body:
        p(hi(c)) +
        `<div style="margin:6px 0 18px"><div style="font:800 38px ${FONT};letter-spacing:-0.05em;color:${C.fg}">${esc(usd(d.value))}</div>${change ? `<div style="font:700 14px ${FONT};color:${colour}">${esc(change)}</div>` : ''}</div>` +
        `<div style="font:700 14px ${FONT};color:${C.fg};margin-top:8px">Squads in progress</div>` +
        squads,
      cta: { label: 'Open Stokd', url: env.APP_URL },
    }),
    text: plain('Your week on Stokd', `Portfolio ${usd(d.value)}${change ? ` (${change})` : ''}`, d.openSquads.map((s) => `${s.symbol} squad: ${s.seatsTaken}/${s.seats} seats`).join('\n') || 'No squads filling right now.', env.APP_URL, DISCLAIMER, unsubText(c.unsubscribeUrl)),
  };
}

/**
 * Puts the person's anti-phishing code at the very top of an email (Settings > Security), as exchanges do: an email
 * that claims to be from Stokd but lacks the code they chose did not come from Stokd. Works on every email this
 * server sends, branded layout or not, by inserting right after <body>. No code: the email is unchanged.
 */
export function withAntiPhishing(mail: Mail, code: string | null | undefined): Mail {
  if (!code) return mail;
  const banner = `<div style="background:${C.bg};padding:14px 16px 0;text-align:center;font:400 12px ${FONT};color:${C.mute}">Your Stokd anti-phishing code: <strong style="font-weight:800;letter-spacing:0.08em;color:${C.gold}">${esc(code)}</strong></div>`;
  // A plain search, no regex, so no input can make it slow.
  const start = mail.html.toLowerCase().indexOf('<body');
  const end = start < 0 ? -1 : mail.html.indexOf('>', start);
  const html = end < 0 ? banner + mail.html : mail.html.slice(0, end + 1) + banner + mail.html.slice(end + 1);
  return { ...mail, html, text: `Your Stokd anti-phishing code: ${code}\n\n${mail.text}` };
}

/** "26 Dec 2026, 14:05 UTC". */
const utc = (d: Date) =>
  `${d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' })} UTC`;

/**
 * Something changed in how this account is protected (a new sign-in, a PIN change, a new delivery address, an AI
 * app connected). Sent whether or not the person takes other Stokd email: it is about their own account.
 */
export function securityAlert(
  c: Ctx,
  d: { title: string; what: string; device: string | null; place: string | null; when: Date },
): Mail {
  const rows: [string, string][] = [];
  if (d.device) rows.push(['Device', d.device]);
  if (d.place) rows.push(['Location', d.place]);
  rows.push(['Time', utc(d.when)]);
  const notYou =
    'If this was you, there is nothing to do. If it wasn’t, open Stokd, go to Settings, then Security, and tap Lock my account: every device is signed out and every connected AI app is cut off at once.';
  const url = `${env.APP_URL}/settings#security`;
  return {
    subject: d.title,
    html: layout({
      preheader: d.what,
      title: d.title,
      body: p(hi(c)) + p(esc(d.what)) + facts(rows) + p(dim(esc(notYou))),
      cta: { label: 'Review account security', url },
    }),
    text: plain(d.title, d.what, rows.map(([k, v]) => `${k}: ${v}`).join('\n'), notYou, url),
  };
}
