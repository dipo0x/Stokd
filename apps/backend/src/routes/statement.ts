import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { requireAuth } from '../auth/session.js';
import { db, schema } from '../db/client.js';
import { emailEnabled, emailStatement } from '../email/send.js';
import { checkEmail } from '../email/validate.js';
import { statementMail } from '../email/statementMail.js';
import { HttpError, keyedLimit, parse } from '../http.js';
import { loadActivity } from './activity.js';

/**
 * Quoted, and defused for spreadsheets: a cell starting with = @ + - (or a tab or CR) can run as a formula in
 * Excel or Sheets. Amounts like "+$5.00" / "−$5.00" are left alone; anything else gets a leading apostrophe.
 */
const csvCell = (v: string) => {
  const safe = /^[=@\t\r]/.test(v) || (/^[+-]/.test(v) && !/^[+-]\$?\d/.test(v)) ? `'${v}` : v;
  return `"${safe.replace(/"/g, '""')}"`;
};
const money = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const label = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

/** Emails the person a statement for a period, to the verified address on their profile. */
export async function statementRoutes(app: FastifyInstance) {
  // It can go to any address the person types, so cap it per wallet too: a stolen session must not turn
  // into a mail cannon, and one account can't flood a stranger's inbox.
  const perWallet = keyedLimit(app, 'statement', { max: 10, timeWindow: '1 hour' }, 'You’ve sent a lot of statements. Try again in an hour.');

  app.register(async (authed) => {
    authed.addHook('preHandler', requireAuth);

    authed.post('/v1/me/statement', { config: { rateLimit: { max: 3, timeWindow: '1 minute' } } }, async (req) => {
      const body = parse(
        z.object({
          network: z.enum(['mainnet', 'testnet']).default('mainnet'),
          /** ISO times; leave both out for everything. */
          from: z.string().datetime().optional(),
          to: z.string().datetime().optional(),
          /** Only these kinds of entry. Leave out for everything. */
          kinds: z.array(z.enum(['deposit', 'withdrawal', 'seat', 'filled', 'sale', 'refund', 'boost'])).max(7).optional(),
          /** Send somewhere other than the account's email. */
          email: z.string().max(320).optional(),
        }),
        req.body,
      );
      if (!emailEnabled) throw new HttpError(503, 'email_off', 'Email isn’t switched on for this build yet');
      await perWallet.hit(req, req.address);

      const user = await db.query.users.findFirst({
        where: eq(schema.users.address, req.address),
        columns: { id: true, email: true, handle: true },
      });
      if (!user?.email) {
        throw new HttpError(422, 'no_email', 'There is no verified email on your account. Sign in with email once, then try again.');
      }

      let recipient = user.email;
      if (body.email && body.email.trim().toLowerCase() !== user.email.toLowerCase()) {
        const check = await checkEmail(body.email);
        if (!check.ok) throw new HttpError(422, 'invalid_email', check.reason);
        recipient = check.email;
      }

      const from = body.from ? Date.parse(body.from) : Number.NEGATIVE_INFINITY;
      const to = body.to ? Date.parse(body.to) : Number.POSITIVE_INFINITY;
      const { items } = await loadActivity(body.network, req.address);
      const rows = items.filter((i) => {
        const t = Date.parse(i.at);
        return t >= from && t <= to && (!body.kinds || body.kinds.includes(i.kind));
      });

      let moneyIn = 0;
      let moneyOut = 0;
      for (const r of rows) {
        if (r.value === undefined || r.status === 'reversed') continue;
        if (r.value > 0) moneyIn += r.value;
        else moneyOut -= r.value;
      }

      const period =
        body.from || body.to ? `${body.from ? label(body.from) : 'the start'} to ${body.to ? label(body.to) : 'today'}` : 'all time';
      const csv = [
        ['Date (UTC)', 'Type', 'Description', 'Status', 'Amount', 'Note', 'Reference'],
        ...rows.map((r) => [r.at, r.kind, r.title, r.status, r.amount, r.amountNote ?? '', r.id]),
      ]
        .map((line) => line.map(csvCell).join(','))
        .join('\n');

      const mail = statementMail({
        handle: user.handle,
        period,
        network: body.network === 'testnet' ? 'Base Sepolia (test network)' : 'Base',
        moneyIn: money(moneyIn),
        moneyOut: money(moneyOut),
        rows: rows.map((r) => ({ at: label(r.at), title: r.title, status: r.status, amount: r.amount })),
      });
      await emailStatement(
        recipient,
        mail,
        { filename: `stokd-statement-${new Date().toISOString().slice(0, 10)}.csv`, content: csv },
        `statement:${user.id}:${Date.now()}`,
      );
      // Masked, so the app can say where it went without showing the whole address.
      const [name, domain] = recipient.split('@');
      return { sent: true, to: `${name!.slice(0, 2)}•••@${domain}`, entries: rows.length };
    });
  });
}
