import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';

import { requireAuth } from '../auth/session.js';
import { db, schema } from '../db/client.js';
import { emailAddress, emailEnabled } from '../email/send.js';
import { esc } from '../email/templates.js';
import { HttpError } from '../http.js';

const FONT = `-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif`;

/**
 * "Delete account" never deletes anything. It emails the person a note that the request was received
 * and that their account, wallet and stock are untouched; going ahead is a separate, human step.
 */
export async function accountRoutes(app: FastifyInstance) {
  app.register(async (authed) => {
    authed.addHook('preHandler', requireAuth);

    authed.post('/v1/me/delete-request', { config: { rateLimit: { max: 2, timeWindow: '1 hour' } } }, async (req) => {
      if (!emailEnabled) throw new HttpError(503, 'email_off', 'Email isn’t switched on for this build yet');
      const user = await db.query.users.findFirst({
        where: eq(schema.users.address, req.address),
        columns: { email: true, handle: true },
      });
      if (!user?.email) {
        throw new HttpError(422, 'no_email', 'There is no verified email on your account to send this to.');
      }

      const who = user.handle ? `@${esc(user.handle)}` : 'your account';
      const subject = 'We got your request to delete your Stokd account';
      const html = `<!doctype html><html><body style="margin:0;padding:32px 16px;background:#0c0b0a"><div style="max-width:520px;margin:0 auto;font-family:${FONT};color:#edebe6">
<div style="font:800 20px ${FONT};letter-spacing:-0.04em;margin-bottom:20px">Stokd</div>
<div style="background:#1a1917;border:1px solid #2a2825;border-radius:22px;padding:28px">
<h1 style="margin:0 0 14px;font:800 24px/1.15 ${FONT};letter-spacing:-0.04em">Request received</h1>
<p style="margin:0 0 14px;font-size:15.5px;line-height:1.6">We got your request to delete ${who}. <b>Nothing has been deleted.</b> Your profile, wallet and anything in it are exactly as you left them.</p>
<p style="margin:0 0 14px;font-size:15.5px;line-height:1.6">If you want to go ahead, reply to this email and we’ll confirm with you before removing anything. If you didn’t ask for this, ignore it.</p>
<p style="margin:0;font-size:13px;line-height:1.6;color:#8f8b83">Stokd never holds your money or your stock, so closing your profile doesn’t move or remove either.</p>
</div></div></body></html>`;
      const text = `Request received\n\nWe got your request to delete ${user.handle ? `@${user.handle}` : 'your account'}. Nothing has been deleted. Your profile, wallet and anything in it are exactly as you left them.\n\nIf you want to go ahead, reply to this email and we'll confirm with you before removing anything. If you didn't ask for this, ignore it.`;
      await emailAddress(user.email, { subject, html, text });

      const [name, domain] = user.email.split('@');
      return { sent: true, to: `${name!.slice(0, 2)}•••@${domain}` };
    });
  });
}
