/**
 * Settings > Security, modelled on what exchanges give their users:
 *
 * GET    /v1/me/security/events     Account activity, newest first (50 a page; `before` pages back by time).
 * GET    /v1/me/sessions            The devices signed in to this account; `current` marks the one asking.
 * DELETE /v1/me/sessions/:id        Signs out one device at once (its access token stops on its next request).
 * POST   /v1/me/lock                Lock my account: every device signed out and every AI app cut off, in one tap,
 *                                   for when something looks wrong. Signing in again with the wallet unlocks it.
 * GET    /v1/me/anti-phishing-code  The code every Stokd email carries, or null.
 * PUT    /v1/me/anti-phishing-code  Sets it ({ code }) or removes it ({ code: null }).
 *
 * Every change here is logged, and the ones that weaken protection are alerted by push and email.
 */
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { clearSessionCookies } from '../auth/cookies.js';
import { clientOf } from '../auth/csrf.js';
import { listSessions, revokeOwnFamily } from '../auth/refreshTokens.js';
import { requireAuth, revokeSessions } from '../auth/session.js';
import { db, schema } from '../db/client.js';
import { HttpError, isoTime, parse } from '../http.js';
import { alertAccount } from '../security/alerts.js';
import { requestMeta } from '../security/device.js';
import { listSecurityEvents, recordSecurityEvent } from '../security/events.js';
import { revokeAllAgents } from './agents.js';

const PAGE = 50;
export const ANTI_PHISHING = /^[A-Za-z0-9]{4,20}$/;

export async function securityRoutes(app: FastifyInstance) {
  app.register(async (authed) => {
    authed.addHook('preHandler', requireAuth);

    authed.get('/v1/me/security/events', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
      const { before } = parse(z.object({ before: isoTime.optional() }), req.query);
      const events = await listSecurityEvents(req.address, PAGE, before ? new Date(before) : undefined);
      return { events, next: events.length === PAGE ? events[events.length - 1]!.createdAt : null };
    });

    authed.get('/v1/me/sessions', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
      const sessions = await listSessions(req.address);
      return {
        sessions: sessions.map((s) => ({
          id: s.familyId,
          device: s.device,
          country: s.country,
          signedInAt: s.signedInAt.toISOString(),
          lastActiveAt: s.lastActiveAt.toISOString(),
          current: s.familyId === req.sessionFamily,
        })),
      };
    });

    authed.delete('/v1/me/sessions/:id', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
      const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
      if (!(await revokeOwnFamily(req.address, id))) throw new HttpError(404, 'not_found', 'No such session');
      await recordSecurityEvent(req.address, 'session_signed_out', requestMeta(req));
      if (id === req.sessionFamily && clientOf(req) === 'web') clearSessionCookies(reply);
      return reply.code(204).send();
    });

    authed.post('/v1/me/lock', { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (req, reply) => {
      // Cut access first; the log and the alert come after, so nothing can delay the lock itself.
      await revokeSessions(req.address);
      const agents = await revokeAllAgents(req.address);
      const meta = requestMeta(req);
      await recordSecurityEvent(req.address, 'account_locked', meta, agents ? `${agents} AI app${agents === 1 ? '' : 's'} cut off` : null);
      alertAccount(req.address, 'account_locked', meta, `${req.address}:${Date.now()}`);
      if (clientOf(req) === 'web') clearSessionCookies(reply);
      return { locked: true, agentsCut: agents };
    });

    authed.get('/v1/me/anti-phishing-code', async (req) => {
      const u = await db.query.users.findFirst({ where: eq(schema.users.address, req.address), columns: { antiPhishingCode: true } });
      return { code: u?.antiPhishingCode ?? null };
    });

    authed.put('/v1/me/anti-phishing-code', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
      const { code } = parse(
        z.object({ code: z.string().trim().regex(ANTI_PHISHING, 'Use 4 to 20 letters and numbers').nullable() }).strict(),
        req.body,
      );
      const rows = await db
        .update(schema.users)
        .set({ antiPhishingCode: code, updatedAt: new Date() })
        .where(eq(schema.users.address, req.address))
        .returning({ id: schema.users.id });
      if (!rows[0]) throw new HttpError(404, 'no_profile', 'Finish setting up your profile first');
      const meta = requestMeta(req);
      await recordSecurityEvent(req.address, code ? 'anti_phishing_set' : 'anti_phishing_removed', meta);
      // The alert email goes out after the change, so it already carries the new code (or none).
      alertAccount(req.address, code ? 'anti_phishing_set' : 'anti_phishing_removed', meta, `${rows[0].id}:${Date.now()}`);
      return { code };
    });
  });
}
