/**
 * Writes every template to HTML files so you can open them in a browser, and (with a recipient) sends
 * them for real:  npm run email:preview -- ./out          npm run email:preview -- ./out you@example.com
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { emailAddress, emailEnabled } from './send.js';
import { receipt, squadFilled, squadOneLeft, squadRefunded, weeklyDigest, type Mail } from './templates.js';

const [dir = './email-preview', to] = process.argv.slice(2);
const ctx = { handle: 'alex', unsubscribeUrl: 'https://example.com/unsubscribe' };
const tx = '0x' + 'ab'.repeat(32);
const all: Record<string, Mail> = {
  'squad-one-left': squadOneLeft(ctx, { squadId: '12', symbol: 'AAPL', seatPrice: '50000000' }),
  'squad-filled': squadFilled(ctx, { squadId: '12', symbol: 'AAPL', seats: 5, spent: '250000000', txHash: tx }),
  'squad-refunded': squadRefunded(ctx, { squadId: '12', symbol: 'AAPL', seatPrice: '50000000' }),
  'receipt-buy': receipt(ctx, { kind: 'buy', symbol: 'NVDA', amountUsdc: '100000000', shares: '0.62', txHash: tx }),
  'weekly-digest': weeklyDigest(ctx, { value: '1824500000', changePct: 3.42, openSquads: [{ squadId: '12', symbol: 'AAPL', seatsTaken: 3, seats: 5 }] }),
};
mkdirSync(dir, { recursive: true });
for (const [name, mail] of Object.entries(all)) writeFileSync(join(dir, `${name}.html`), mail.html);
console.log(`wrote ${Object.keys(all).length} previews to ${dir}`);
if (to) {
  if (!emailEnabled) throw new Error('Set RESEND_API_KEY to send');
  for (const mail of Object.values(all)) await emailAddress(to, { ...mail, subject: `[preview] ${mail.subject}` });
  console.log(`sent to ${to}`);
}
