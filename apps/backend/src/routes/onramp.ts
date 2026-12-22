/**
 * Top-ups with real money (bank transfer, card), through Onramper: a licensed aggregator that
 * does the identity checks and takes the payment, then sends USDC on Base straight to the
 * person's own wallet. Stokd never touches the money. This only builds a signed checkout link
 * with the wallet address locked in, so nobody can swap it for another address.
 */
import { createHash, randomUUID, sign } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { requireAuth } from '../auth/session.js';
import { env } from '../env.js';
import { HttpError, parse } from '../http.js';
import { clientIp } from '../clientIp.js';

const query = z.object({
  method: z.enum(['bank', 'card']).default('bank'),
  fiat: z.string().regex(/^[A-Za-z]{3}$/).optional(),
});

const EMPTY_BODY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

/** Onramper signature V2: Ed25519 over a fixed 8-line string. Signed here, never in the app. */
function signedUrl(fields: Record<string, string>) {
  const timestamp = new Date().toISOString();
  const nonce = randomUUID();
  const canonical = new URLSearchParams(fields);
  canonical.sort();
  const content = ['ONRAMPER-SIG-V2', timestamp, nonce, 'GET', '/', canonical.toString(), '', EMPTY_BODY_SHA256].join('\n');
  const key = env.ONRAMPER_SIGNING_KEY!.replace(/\\n/g, '\n');
  const signature = sign(null, Buffer.from(content), key).toString('base64');

  const url = new URL('https://buy.onramper.com');
  for (const [k, v] of Object.entries(fields)) url.searchParams.set(k, v);
  url.searchParams.set('sigV2', `v2:${signature}`);
  url.searchParams.set('sigV2Timestamp', timestamp);
  url.searchParams.set('sigV2Nonce', nonce);
  url.searchParams.set('sigV2Fields', Object.keys(fields).join(','));
  return url.toString();
}

export async function onrampRoutes(app: FastifyInstance) {
  app.register(async (authed) => {
    authed.addHook('preHandler', requireAuth);

    // Which top-up routes are switched on, so the app can show real buttons or "soon".
    authed.get('/v1/onramp/status', async () => ({ ready: !!(env.ONRAMPER_API_KEY && env.ONRAMPER_SIGNING_KEY) }));

    authed.get('/v1/onramp/url', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
      if (!env.ONRAMPER_API_KEY || !env.ONRAMPER_SIGNING_KEY) {
        throw new HttpError(503, 'not_configured', 'Top-ups aren’t switched on yet.');
      }
      const q = parse(query, req.query);
      const fields: Record<string, string> = {
        apiKey: env.ONRAMPER_API_KEY,
        mode: 'buy',
        onlyCryptos: 'USDC_BASE',
        defaultCrypto: 'USDC_BASE',
        networkWallets: `BASE:${req.address}`,
        endUserIpHash: createHash('sha256').update(clientIp(req)).digest('hex'),
        defaultFiat: (q.fiat ?? (q.method === 'bank' ? 'NGN' : 'USD')).toUpperCase(),
        partnerContext: `stokd:${req.address.slice(2, 10)}`,
      };
      return { url: signedUrl(fields) };
    });
  });
}
