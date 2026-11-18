import { env } from '../env.js';
import { esc, type Mail } from './templates.js';

const C = { bg: '#0c0b0a', card: '#1a1917', raised: '#232120', line: '#2a2825', fg: '#edebe6', body: '#c9c5bc', mute: '#8f8b83', gold: '#d9d0ae', goldDeep: '#b8ae7e', ink: '#14120e' };
const FONT = `-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif`;

const perk = (title: string, text: string) =>
  `<tr><td style="padding:0 0 18px"><table role="presentation" cellpadding="0" cellspacing="0" width="100%"><tr>
<td width="8" valign="top" style="padding-top:8px"><div style="width:6px;height:6px;border-radius:3px;background:${C.gold};font-size:0;line-height:0">&nbsp;</div></td>
<td style="padding-left:12px;font:400 14.5px/1.55 ${FONT};color:${C.body}"><b style="color:${C.fg};font-weight:700">${esc(title)}</b><br>${esc(text)}</td></tr></table></td></tr>`;

/** The sign-up / sign-in code email. */
export function codeMail(code: string): Mail {
  const digits = code
    .split('')
    .map(
      (d) =>
        `<td style="padding:0 4px"><div style="width:44px;height:58px;line-height:58px;text-align:center;background:${C.raised};border:1px solid ${C.line};border-radius:14px;font:800 28px/58px ${FONT};color:${C.fg}">${esc(d)}</div></td>`,
    )
    .join('');
  const subject = `${code} is your Stokd code`;
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark light"><meta name="supported-color-schemes" content="dark light"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:${C.bg}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${C.bg}">Your code is ${esc(code)}. It works for 10 minutes.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.bg}"><tr><td align="center" style="padding:36px 16px 44px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">

<tr><td style="background:${C.card};border:1px solid ${C.line};border-radius:28px;overflow:hidden" align="center">
<a href="${esc(env.APP_URL)}" style="display:block;text-decoration:none"><img src="${esc(env.APP_URL)}/email/banner.jpg" width="558" alt="Stokd. Buy stocks together." style="display:block;width:100%;max-width:558px;height:auto;border:0;background:${C.bg};color:${C.fg};font:800 22px ${FONT}"></a>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:34px 28px 36px">
<div style="font:700 12px ${FONT};letter-spacing:0.16em;color:${C.gold};text-transform:uppercase">Confirm your email</div>
<h1 style="margin:14px 0 10px;font:800 28px/1.15 ${FONT};letter-spacing:-0.045em;color:${C.fg}">Here’s your code</h1>
<p style="margin:0 0 28px;font:400 15.5px/1.6 ${FONT};color:${C.body}">Enter it in the Stokd app to finish setting up your account.</p>
<table role="presentation" cellpadding="0" cellspacing="0" align="center"><tr>${digits}</tr></table>
<p style="margin:22px 0 0;font:500 13px/1.5 ${FONT};color:${C.mute}">The code works for 10 minutes and only once.</p>
</td></tr></table>
</td></tr>

<tr><td style="padding:30px 10px 4px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${perk('Squads', 'Pool money with friends and buy a tokenized stock together.')}
${perk('Your own wallet', 'Your money and stock sit in a wallet only your phone can open. Stokd never holds them.')}
${perk('Real stocks, real prices', 'Live prices on Base, for the companies you already know.')}
</table></td></tr>

<tr><td style="padding:18px 10px 0;border-top:1px solid ${C.line};font:400 12.5px/1.65 ${FONT};color:${C.mute}">
<b style="color:${C.body};font-weight:600">Didn’t ask for this?</b> Ignore this email. Nobody can get into your account with a code alone, and no one at Stokd will ever ask you for it.
</td></tr>

<tr><td style="padding:22px 10px 0;font:400 12px/1.65 ${FONT};color:${C.mute}">
Tokenized stocks track a company’s price. They give no ownership or voting rights in the company. Nothing here is investment advice.<br><br>
<a href="${esc(env.APP_URL)}" style="color:${C.gold};text-decoration:none;font-weight:600">stokdapp.xyz</a>
</td></tr>

</table></td></tr></table></body></html>`;
  const text = `Stokd\n\nYour code is ${code}\n\nEnter it in the Stokd app to finish setting up your account. It works for 10 minutes and only once.\n\nDidn't ask for this? Ignore this email. No one at Stokd will ever ask you for the code.\n\n${env.APP_URL}`;
  return { subject, html, text };
}
