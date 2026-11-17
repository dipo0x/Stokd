import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { requireAuth } from '../auth/session.js';
import { marketClient } from '../chain/market.js';
import { publicClient } from '../chain/client.js';
import { db, schema } from '../db/client.js';
import { emailUsers, readUnsubscribeToken } from '../email/send.js';
import { checkEmail } from '../email/validate.js';
import { receipt } from '../email/templates.js';
import { HttpError, parse, uintString } from '../http.js';

const page = (msg: string) =>
  `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Stokd</title><body style="margin:0;background:#0c0b0a;color:#edebe6;font:16px -apple-system,Helvetica,Arial,sans-serif;display:grid;place-items:center;min-height:100vh"><div style="max-width:420px;padding:24px;text-align:center"><div style="font-weight:800;font-size:22px;letter-spacing:-0.04em;margin-bottom:12px">Stokd</div>${msg}</div>`;

const receiptBody = z.object({
  txHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/),
  kind: z.enum(['buy', 'sell']),
  symbol: z.string().regex(/^[A-Za-z0-9.]{1,12}$/),
  /** What the app showed for the trade, USDC base units / shares as text. Only ever emailed back to the sender. */
  amountUsdc: uintString.optional(),
  shares: z.string().max(40).optional(),
});

export async function emailRoutes(app: FastifyInstance) {
  // Is this address worth sending a code to? The app asks before it has Privy send one.
  app.post(
    '/v1/auth/email-check',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req) => {
      const { email } = parse(z.object({ email: z.string().min(1).max(320) }), req.body);
      const result = await checkEmail(email);
      if (!result.ok) throw new HttpError(422, 'invalid_email', result.reason);
      return { ok: true, email: result.email };
    },
  );

  // One-click unsubscribe (also the target of the List-Unsubscribe header).
  const off = async (token: string | undefined) => {
    const userId = token ? readUnsubscribeToken(token) : null;
    if (!userId) return false;
    await db.update(schema.users).set({ emailOptIn: false }).where(eq(schema.users.id, userId));
    return true;
  };
  app.get('/v1/email/unsubscribe', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const ok = await off((req.query as { t?: string }).t);
    return reply
      .type('text/html')
      .code(ok ? 200 : 400)
      .send(page(ok ? '<p>You are unsubscribed. We will not email you again.</p>' : '<p>That link is not valid.</p>'));
  });
  app.post('/v1/email/unsubscribe', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const ok = await off((req.query as { t?: string }).t);
    return reply.code(ok ? 204 : 400).send();
  });

  app.register(async (authed) => {
    authed.addHook('preHandler', requireAuth);

    authed.get('/v1/me/email', async (req) => {
      const u = await db.query.users.findFirst({ where: eq(schema.users.address, req.address) });
      if (!u) throw new HttpError(404, 'no_profile', 'Create a profile first');
      return { email: u.email, optIn: u.emailOptIn };
    });

    authed.put('/v1/me/email', async (req) => {
      const { optIn } = parse(z.object({ optIn: z.boolean() }), req.body);
      const [u] = await db.update(schema.users).set({ emailOptIn: optIn }).where(eq(schema.users.address, req.address)).returning();
      if (!u) throw new HttpError(404, 'no_profile', 'Create a profile first');
      return { email: u.email, optIn: u.emailOptIn };
    });

    // Receipt for a trade the person just made. The transaction must exist on Base and come from their wallet.
    authed.post('/v1/me/receipts', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
      const body = parse(receiptBody, req.body);
      const hash = body.txHash as `0x${string}`;
      let found: { chainId: number; status: string; from: string } | null = null;
      for (const [client, chainId] of [[marketClient, 8453], [publicClient, publicClient.chain?.id ?? 84532]] as const) {
        try {
          const r = await client.getTransactionReceipt({ hash });
          found = { chainId, status: r.status, from: r.from.toLowerCase() };
          break;
        } catch {
          /* not on this chain */
        }
      }
      if (!found) throw new HttpError(404, 'tx_not_found', 'That transaction is not confirmed yet');
      if (found.from !== req.address) throw new HttpError(403, 'not_your_tx', 'That transaction is not from your wallet');
      if (found.status !== 'success') throw new HttpError(409, 'tx_failed', 'That transaction failed');
      const user = await db.query.users.findFirst({ columns: { id: true }, where: eq(schema.users.address, req.address) });
      if (!user) throw new HttpError(404, 'no_profile', 'Create a profile first');
      const sent = await emailUsers(`receipt:${body.txHash}`, [user.id], (ctx) =>
        receipt(ctx, { kind: body.kind, symbol: body.symbol.toUpperCase(), amountUsdc: body.amountUsdc, shares: body.shares, txHash: body.txHash, chainId: found!.chainId }),
      );
      return reply.code(202).send({ sent: sent > 0 });
    });
  });
}
