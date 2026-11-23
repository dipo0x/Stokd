/**
 * Where the person lives, and whether they may trade (geo/eligibility.ts has the rules).
 *
 * GET  /v1/me/eligibility  what the apps check before showing a Buy button.
 * PUT  /v1/me/residence    the person's own declaration: country of residence and "I am not a US person".
 *
 * The declaration is tied to the country it was made for: changing the country here or in the profile
 * (PUT /v1/me) clears it unless the same request confirms it again.
 */
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { requireAuth } from '../auth/session.js';
import { db, schema } from '../db/client.js';
import { eligibility, MESSAGES, residenceBlocked, US } from '../geo/eligibility.js';
import { HttpError, parse } from '../http.js';

export const countryCode = z
  .string()
  .regex(/^[A-Za-z]{2}$/, 'must be an ISO 3166-1 alpha-2 country code')
  .transform((v) => v.toUpperCase());

export const residenceBody = z
  .object({
    country: countryCode,
    /** Must be exactly true: the person ticked "I am not a US person and I'm not acting for one". */
    notUsPerson: z.literal(true),
  })
  .strict();

export async function residenceRoutes(app: FastifyInstance) {
  app.register(async (authed) => {
    authed.addHook('preHandler', requireAuth);

    authed.get('/v1/me/eligibility', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req) => eligibility(req));

    authed.put('/v1/me/residence', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
      const body = parse(residenceBody, req.body);
      // Nothing is saved for a blocked country: the person can't trade either way, and a stored "US" would only
      // read as a confirmation that was never possible.
      if (residenceBlocked(body.country)) {
        throw new HttpError(451, 'region_restricted', US.has(body.country) ? MESSAGES.us_person : MESSAGES.country);
      }
      const [row] = await db
        .update(schema.users)
        .set({ country: body.country, notUsPersonAt: new Date(), updatedAt: new Date() })
        .where(eq(schema.users.address, req.address))
        .returning({ id: schema.users.id });
      if (!row) throw new HttpError(404, 'no_profile', 'Create a profile first');
      return eligibility(req);
    });
  });
}
