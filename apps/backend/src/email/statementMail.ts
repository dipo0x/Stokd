/** The statement email: totals in and out, the latest lines, and the full list attached as a CSV. */
import type { Mail } from './templates.js';
import { esc } from './templates.js';

const C = { bg: '#0c0b0a', card: '#1a1917', line: '#2a2825', fg: '#edebe6', mute: '#8f8b83', gold: '#d9d0ae' };
const FONT = `-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif`;

export type StatementRow = { at: string; title: string; status: string; amount: string };

export function statementMail(d: {
  handle?: string | null;
  period: string;
  network: string;
  moneyIn: string;
  moneyOut: string;
  rows: StatementRow[];
}): Mail {
  const title = `Your Stokd statement · ${d.period}`;
  const shown = d.rows.slice(0, 40);
  const hi = d.handle ? `Hi @${esc(d.handle)},` : 'Hi,';
  const cell = `padding:10px 0;border-bottom:1px solid ${C.line};font:400 13px ${FONT};`;
  const lines = shown.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0 6px;border-top:1px solid ${C.line}">${shown
        .map(
          (r) =>
            `<tr><td style="${cell}color:${C.mute}">${esc(r.at)}</td><td style="${cell}padding-left:8px;color:${C.fg};font-weight:600">${esc(r.title)}<br><span style="font-weight:400;color:${C.mute}">${esc(r.status)}</span></td><td align="right" style="${cell}color:${C.fg};font-weight:700">${esc(r.amount)}</td></tr>`,
        )
        .join('')}</table>`
    : `<p style="margin:14px 0;color:${C.mute}">No activity in this period.</p>`;
  const fact = (k: string, v: string) =>
    `<tr><td style="padding:12px 0;border-bottom:1px solid ${C.line};font:400 14px ${FONT};color:${C.mute}">${k}</td><td align="right" style="padding:12px 0;border-bottom:1px solid ${C.line};font:700 14px ${FONT};color:${C.fg}">${esc(v)}</td></tr>`;

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:${C.bg}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.bg}"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px">
<tr><td style="padding:0 4px 22px;font:800 20px ${FONT};letter-spacing:-0.04em;color:${C.fg}">Stokd</td></tr>
<tr><td style="background:${C.card};border:1px solid ${C.line};border-radius:22px;padding:30px 28px">
<h1 style="margin:0 0 14px;font:800 24px/1.15 ${FONT};letter-spacing:-0.04em;color:${C.fg}">${esc(title)}</h1>
<p style="margin:0 0 14px;font:400 15.5px/1.6 ${FONT};color:${C.fg}">${hi} here is your statement for ${esc(d.period)} on ${esc(d.network)}. The full list is attached as a spreadsheet (CSV).</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0 6px;border-top:1px solid ${C.line}">${fact('Money in', d.moneyIn)}${fact('Money out', d.moneyOut)}${fact('Entries', String(d.rows.length))}</table>
${lines}
${d.rows.length > shown.length ? `<p style="margin:10px 0 0;font:400 13px ${FONT};color:${C.mute}">Showing the latest ${shown.length}. Everything is in the attachment.</p>` : ''}
</td></tr>
<tr><td style="padding:22px 6px 0;font:400 12px/1.6 ${FONT};color:${C.mute}">You asked for this statement in the Stokd app. Tokenized stocks track a company's price and give no ownership or voting rights. Nothing here is investment advice.</td></tr>
</table></td></tr></table></body></html>`;

  const text = [
    `${title}`,
    `Money in: ${d.moneyIn}\nMoney out: ${d.moneyOut}\nEntries: ${d.rows.length}`,
    shown.map((r) => `${r.at}  ${r.title}  ${r.status}  ${r.amount}`).join('\n'),
    'The full list is attached as a CSV.',
  ].join('\n\n');

  return { subject: title, html, text };
}
