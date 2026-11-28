/**
 * Webhooks from Alchemy Notify and Moralis Streams: "an ERC-20 just moved for a wallet you watch". Each request
 * is signed by the provider over the exact bytes it sent, so the body is read raw and checked before anything is
 * parsed or acted on. Anything unsigned or badly signed is turned away with 401 and does nothing.
 * What happens next is in market/walletWatch.ts.
 */
import type { FastifyInstance } from 'fastify';

import { onWalletTransfers } from '../market/walletWatch.js';
import { alchemySignatureOk, alchemyTransfers } from '../providers/alchemy.js';
import { moralisSignatureOk, moralisTransfers } from '../providers/moralis.js';

export async function webhookRoutes(app: FastifyInstance) {
  app.register(async (hooks) => {
    // Raw text, so the signature is checked over exactly what was signed. Bounded: these payloads are small.
    hooks.addContentTypeParser('application/json', { parseAs: 'string', bodyLimit: 512 * 1024 }, (_req, body, done) => done(null, body));

    const limit = { config: { rateLimit: { max: 600, timeWindow: '1 minute' } } };

    hooks.post('/v1/webhooks/alchemy', limit, async (req, reply) => {
      const raw = typeof req.body === 'string' ? req.body : '';
      if (!alchemySignatureOk(raw, req.headers['x-alchemy-signature'] as string | undefined)) return reply.code(401).send({ error: 'bad_signature' });
      const n = await onWalletTransfers(alchemyTransfers(safeJson(raw)));
      req.log.info({ provider: 'alchemy', touched: n }, 'wallet webhook');
      return { ok: true };
    });

    hooks.post('/v1/webhooks/moralis', limit, async (req, reply) => {
      const raw = typeof req.body === 'string' ? req.body : '';
      if (!moralisSignatureOk(raw, req.headers['x-signature'] as string | undefined)) return reply.code(401).send({ error: 'bad_signature' });
      // Moralis sends each block twice (unconfirmed, then confirmed); the first is the fast one, the second is a no-op.
      const n = await onWalletTransfers(moralisTransfers(safeJson(raw)));
      req.log.info({ provider: 'moralis', touched: n }, 'wallet webhook');
      return { ok: true };
    });
  });
}

function safeJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
