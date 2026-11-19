import { eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';

import { checkDeleteToken, deleteConfirmUrl, eraseWithToken } from '../account/erase.js';
import { requireAuth } from '../auth/session.js';
import { db, schema } from '../db/client.js';
import { emailAddress, emailEnabled } from '../email/send.js';
import { esc } from '../email/templates.js';
import { HttpError, keyedLimit } from '../http.js';

const FONT = `-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif`;

/** The confirm pages are plain HTML: no script, nothing loaded, not frameable, posts only back here. */
const PAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'";

const page = (body: string) =>
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>Stokd</title><body style="margin:0;background:#0c0b0a;color:#edebe6;font:16px ${FONT};display:grid;place-items:center;min-height:100vh"><div style="max-width:440px;padding:24px;text-align:center;line-height:1.55"><div style="font-weight:800;font-size:22px;letter-spacing:-0.04em;margin-bottom:12px">Stokd</div>${body}</div></body></html>`;

const BAD_LINK = page('<p>This link has expired or was already used. To delete your account, ask again from Settings in the app.</p>');

function sendPage(reply: FastifyReply, status: number, html: string) {
  return reply
    .code(status)
    .type('text/html; charset=utf-8')
    .header('content-security-policy', PAGE_CSP)
    .header('cache-control', 'no-store')
    .send(html);
}

const tokenOf = (src: unknown) => {
  const r = z.object({ t: z.string().min(1).max(300) }).safeParse(src);
  return r.success ? r.data.t : null;
};

/**
 * "Delete account": POST /v1/me/delete-request emails the person a signed link that works once, for 24
 * hours. Opening it shows a confirm page (a GET never deletes anything, so mail scanners that follow
 * links can't); its button POSTs back and the account is erased (account/erase.ts).
 */
export async function accountRoutes(app: FastifyInstance) {
  // The confirm page and the erasure. Public: the signed link is the credential.
  app.register(async (pub) => {
    // The confirm button is a plain HTML form post.
    pub.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string', bodyLimit: 2048 }, (_req, body, done) => {
      done(null, Object.fromEntries(new URLSearchParams(body as string)));
    });
    const limit = { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } };

    pub.get('/v1/account/delete', limit, async (req, reply) => {
      const t = tokenOf(req.query);
      const account = t ? await checkDeleteToken(t) : null;
      if (!t || !account) return sendPage(reply, 400, BAD_LINK);
      const who = account.handle ? `<b>@${esc(account.handle)}</b>` : 'your account';
      return sendPage(
        reply,
        200,
        page(`<h1 style="margin:0 0 12px;font-size:24px;letter-spacing:-0.03em">Delete your Stokd account?</h1>
<p style="margin:0 0 12px">This permanently removes ${who}: your profile, email, alerts, devices, connected AI apps and your squad chat messages. It can’t be undone.</p>
<p style="margin:0 0 20px;color:#8f8b83;font-size:14px">Your wallet and everything in it stay yours. Stokd never holds your money or your stock. Squads, seats and boosts live on the public Base blockchain and stay there.</p>
<form method="post" action="/v1/account/delete"><input type="hidden" name="t" value="${esc(t)}"><button type="submit" style="font:700 16px ${FONT};background:#e5484d;color:#fff;border:0;border-radius:14px;padding:14px 22px;cursor:pointer">Delete my account</button></form>
<p style="margin:18px 0 0;color:#8f8b83;font-size:14px">Changed your mind? Close this page. Nothing happens unless you press the button.</p>`),
      );
    });

    pub.post('/v1/account/delete', limit, async (req, reply) => {
      const t = tokenOf(req.body);
      const done = t ? await eraseWithToken(t) : null;
      if (!done) return sendPage(reply, 400, BAD_LINK);
      // The user id only: no email, handle or address in the logs.
      req.log.info({ userId: done.userId }, 'account erased');
      return sendPage(
        reply,
        200,
        page(`<h1 style="margin:0 0 12px;font-size:24px;letter-spacing:-0.03em">Your account is deleted</h1>
<p style="margin:0 0 12px">Your Stokd profile and everything tied to it are gone, and you’ve been signed out everywhere.</p>
<p style="margin:0;color:#8f8b83;font-size:14px">Your wallet and anything in it are untouched. You can sign in again with it any time to start fresh.</p>`),
      );
    });
  });

  const perWallet = keyedLimit(app, 'delete-request', { max: 2, timeWindow: '1 hour' });

  app.register(async (authed) => {
    authed.addHook('preHandler', requireAuth);

    authed.post('/v1/me/delete-request', { config: { rateLimit: { max: 2, timeWindow: '1 hour' } } }, async (req) => {
      if (!emailEnabled) throw new HttpError(503, 'email_off', 'Email isn’t switched on for this build yet');
      await perWallet.hit(req, req.address);
      const user = await db.query.users.findFirst({
        where: eq(schema.users.address, req.address),
        columns: { id: true, address: true, email: true, handle: true },
      });
      if (!user?.email) {
        throw new HttpError(422, 'no_email', 'There is no verified email on your account to send this to.');
      }

      const who = user.handle ? `@${esc(user.handle)}` : 'your account';
      const link = deleteConfirmUrl(user);
      const subject = 'Confirm you want to delete your Stokd account';
      const html = `<!doctype html><html><body style="margin:0;padding:32px 16px;background:#0c0b0a"><div style="max-width:520px;margin:0 auto;font-family:${FONT};color:#edebe6">
<div style="font:800 20px ${FONT};letter-spacing:-0.04em;margin-bottom:20px">Stokd</div>
<div style="background:#1a1917;border:1px solid #2a2825;border-radius:22px;padding:28px">
<h1 style="margin:0 0 14px;font:800 24px/1.15 ${FONT};letter-spacing:-0.04em">Confirm account deletion</h1>
<p style="margin:0 0 14px;font-size:15.5px;line-height:1.6">We got your request to delete ${who}. <b>Nothing has been deleted yet.</b> To go ahead, open this link and confirm. It works once, for 24 hours.</p>
<p style="margin:0 0 18px"><a href="${esc(link)}" style="display:inline-block;background:#edebe6;color:#0c0b0a;font:700 15px ${FONT};text-decoration:none;border-radius:14px;padding:13px 20px">Review and delete</a></p>
<p style="margin:0 0 14px;font-size:15.5px;line-height:1.6">Deleting removes your profile, email, alerts, devices, connected AI apps and squad chat messages, and signs you out everywhere. If you didn’t ask for this, ignore this email and nothing changes.</p>
<p style="margin:0;font-size:13px;line-height:1.6;color:#8f8b83">Stokd never holds your money or your stock, so deleting your account doesn’t move or remove either. Squads, seats and boosts are on the public Base blockchain and stay there.</p>
</div></div></body></html>`;
      const text = `Confirm account deletion\n\nWe got your request to delete ${user.handle ? `@${user.handle}` : 'your account'}. Nothing has been deleted yet. To go ahead, open this link and confirm. It works once, for 24 hours:\n\n${link}\n\nDeleting removes your profile, email, alerts, devices, connected AI apps and squad chat messages, and signs you out everywhere. If you didn't ask for this, ignore this email and nothing changes.\n\nStokd never holds your money or your stock, so deleting your account doesn't move or remove either.`;
      await emailAddress(user.email, { subject, html, text });

      const [name, domain] = user.email.split('@');
      return { sent: true, to: `${name!.slice(0, 2)}•••@${domain}` };
    });
  });
}
