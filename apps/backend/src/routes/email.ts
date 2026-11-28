import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { decodeEventLog, erc20Abi, parseAbi, type TransactionReceipt } from 'viem';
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
  shares: z.string().regex(/^\d{1,30}(\.\d{1,18})?$/, 'must be a number').optional(),
});

/** ERC-4337 EntryPoints a Base Account (smart wallet) transaction goes through: v0.6 and v0.7. */
const ENTRY_POINTS = new Set(['0x5ff137d4b0fdcd49dca30c7cf57e578a026d2789', '0x0000000071727de22e5e9d8baf0edac6f37da032']);
/** The same event in v0.6 and v0.7. */
const entryPointAbi = parseAbi([
  'event UserOperationEvent(bytes32 indexed userOpHash, address indexed sender, address indexed paymaster, uint256 nonce, bool success, uint256 actualGasCost, uint256 actualGasUsed)',
]);

/**
 * Whether this transaction is the caller's, and whether the caller's part of it succeeded. A smart
 * wallet's transaction is sent by a bundler (`from` is the bundler), so it is also the caller's when an
 * EntryPoint logged a UserOperation from their wallet, or when it moved an ERC-20 from or to their wallet.
 */
export function ownTx(r: TransactionReceipt, wallet: string): { mine: boolean; ok: boolean } {
  const txOk = r.status === 'success';
  if (r.from.toLowerCase() === wallet) return { mine: true, ok: txOk };
  let ops = 0;
  let opsOk = 0;
  let transfer = false;
  for (const l of r.logs) {
    if (ENTRY_POINTS.has(l.address.toLowerCase())) {
      try {
        const ev = decodeEventLog({ abi: entryPointAbi, data: l.data, topics: l.topics, strict: true });
        if (ev.eventName === 'UserOperationEvent' && ev.args.sender.toLowerCase() === wallet) {
          ops++;
          if (ev.args.success) opsOk++;
        }
      } catch {
        /* another EntryPoint event */
      }
      continue;
    }
    try {
      // strict: an ERC-721 Transfer (tokenId indexed, so 4 topics) does not decode as an ERC-20 one.
      const ev = decodeEventLog({ abi: erc20Abi, eventName: 'Transfer', data: l.data, topics: l.topics, strict: true });
      if (ev.args.from.toLowerCase() === wallet || ev.args.to.toLowerCase() === wallet) transfer = true;
    } catch {
      /* not an ERC-20 Transfer */
    }
  }
  // A bundle can succeed while the caller's own UserOperation inside it reverted.
  if (ops > 0) return { mine: true, ok: txOk && opsOk > 0 };
  return { mine: transfer, ok: txOk };
}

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
  const off = async (query: unknown) => {
    const q = z.object({ t: z.string().max(300).optional() }).safeParse(query);
    const token = q.success ? q.data.t : undefined;
    const userId = token ? readUnsubscribeToken(token) : null;
    if (userId && !z.string().uuid().safeParse(userId).success) return false;
    if (!userId) return false;
    await db.update(schema.users).set({ emailOptIn: false }).where(eq(schema.users.id, userId));
    return true;
  };
  app.get('/v1/email/unsubscribe', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const ok = await off(req.query);
    return reply
      .type('text/html')
      .header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'")
      .code(ok ? 200 : 400)
      .send(page(ok ? '<p>You are unsubscribed. We will not email you again.</p>' : '<p>That link is not valid.</p>'));
  });
  app.post('/v1/email/unsubscribe', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const ok = await off(req.query);
    return reply.code(ok ? 204 : 400).send();
  });

  app.register(async (authed) => {
    authed.addHook('preHandler', requireAuth);

    // Before the profile form sends a code: is this email free for this wallet? One account per email, so an address
    // another wallet already uses should be turned away here, not after the person has typed a code. Only for signed-in
    // callers and rate limited, so it is not a way to look up who has an account.
    authed.post('/v1/me/email-check', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
      const { email } = parse(z.object({ email: z.string().min(1).max(320) }), req.body);
      const result = await checkEmail(email);
      if (!result.ok) throw new HttpError(422, 'invalid_email', result.reason);
      const owner = await db.query.users.findFirst({ where: eq(schema.users.email, result.email.toLowerCase()), columns: { address: true } });
      return { ok: true, email: result.email, available: !owner || owner.address === req.address };
    });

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

    // Receipt for a trade the person just made. The transaction must exist on Base and be their wallet's:
    // sent by it, or (smart wallets) carrying its UserOperation or an ERC-20 transfer from or to it.
    authed.post('/v1/me/receipts', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
      const body = parse(receiptBody, req.body);
      const hash = body.txHash as `0x${string}`;
      let found: { chainId: number; mine: boolean; ok: boolean } | null = null;
      for (const [client, chainId] of [[marketClient, 8453], [publicClient, publicClient.chain?.id ?? 84532]] as const) {
        let r: TransactionReceipt;
        try {
          r = await client.getTransactionReceipt({ hash });
        } catch {
          continue; /* not on this chain */
        }
        found = { chainId, ...ownTx(r, req.address) };
        break;
      }
      if (!found) throw new HttpError(404, 'tx_not_found', 'That transaction is not confirmed yet');
      if (!found.mine) throw new HttpError(403, 'not_your_tx', 'That transaction is not from your wallet');
      if (!found.ok) throw new HttpError(409, 'tx_failed', 'That transaction failed');
      const user = await db.query.users.findFirst({ columns: { id: true }, where: eq(schema.users.address, req.address) });
      if (!user) throw new HttpError(404, 'no_profile', 'Create a profile first');
      const sent = await emailUsers(`receipt:${body.txHash}`, [user.id], (ctx) =>
        receipt(ctx, { kind: body.kind, symbol: body.symbol.toUpperCase(), amountUsdc: body.amountUsdc, shares: body.shares, txHash: body.txHash, chainId: found!.chainId }),
      );
      return reply.code(202).send({ sent: sent > 0 });
    });
  });
}
