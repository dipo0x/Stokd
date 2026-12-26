/**
 * Connecting an AI app (Claude, Cursor, Codex) to a person's Stokd account, and the limits it acts within.
 *
 * Sign-in is OAuth 2.1 the way MCP clients expect it: the app discovers this server from the MCP endpoint's
 * 401, registers itself (dynamic client registration), sends the person to Stokd's /connect page to approve
 * (PKCE, S256 only), then swaps the code for a short-lived access token and a rotating refresh token. Each
 * approval is one "agent connection" the person can revoke from the Agents page; revoking stops it at once.
 *
 * Limits: a per-buy cap Stokd enforces, and a daily cap signed as a Base Account spend permission that the
 * chain enforces. Nothing here moves money; buying arrives in phase 3.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import { and, desc, eq, gt, isNull, lt } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { jwtVerify, SignJWT } from 'jose';
import type { Address, Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { z } from 'zod';

import { requireAuth } from '../auth/session.js';
import { publicClient } from '../chain/client.js';
import { verifySpendPermission } from '../chain/spendPermission.js';
import { db, schema } from '../db/client.js';
import { keyFor } from '../auth/keys.js';
import { assertCanTrade } from '../geo/eligibility.js';
import { env } from '../env.js';
import { addressString, HttpError, parse } from '../http.js';
import { alertAccount } from '../security/alerts.js';
import { requestMeta } from '../security/device.js';
import { recordSecurityEvent } from '../security/events.js';

const API = env.API_PUBLIC_URL.replace(/\/$/, '');
export const MCP_RESOURCE = `${API}/mcp`;
export const RESOURCE_METADATA_URL = `${API}/.well-known/oauth-protected-resource/mcp`;

const CODE_TTL_MS = 5 * 60 * 1000;
const ACCESS_TTL = '1h';
const ACCESS_TTL_S = 3600;
/** Its own key (AGENT_TOKEN_SECRET), never JWT_SECRET: an agent token can't be a session token, by key as well as by claims. */
const secret = keyFor('agent-token');

/** PKCE S256 challenges are base64url SHA-256 (43 chars); RFC 7636 allows 43-128 of these characters. */
const pkceChallenge = z.string().regex(/^[A-Za-z0-9_-]{43,128}$/);
const tokenField = z.string().min(1).max(512);
const tokenBody = z.discriminatedUnion('grant_type', [
  z.object({
    grant_type: z.literal('authorization_code'),
    code: tokenField,
    code_verifier: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/),
    redirect_uri: z.string().max(500),
    client_id: z.string().max(80),
  }),
  z.object({ grant_type: z.literal('refresh_token'), refresh_token: tokenField, client_id: z.string().max(80).optional() }),
]);


const sha = (v: string) => createHash('sha256').update(v).digest('hex');
const token = (bytes = 32) => randomBytes(bytes).toString('base64url');

/** Cuts off every AI app connected to this wallet (Lock my account). Returns how many were connected. */
export async function revokeAllAgents(address: string): Promise<number> {
  const rows = await db
    .update(schema.agentConnections)
    .set({ revokedAt: new Date() })
    .where(and(eq(schema.agentConnections.address, address.toLowerCase()), isNull(schema.agentConnections.revokedAt)))
    .returning({ id: schema.agentConnections.id });
  return rows.length;
}

/** The address agents spend through, or null when buying is switched off on this server. */
export const agentSpender: Address | null = (() => {
  if (!env.AGENT_SPENDER_KEY) return null;
  try {
    return privateKeyToAccount(env.AGENT_SPENDER_KEY as `0x${string}`).address;
  } catch {
    console.error('AGENT_SPENDER_KEY is not a valid private key; agent buying is off');
    return null;
  }
})();

/** USDC on the chain squads run on (the spend permission's token). */
export const agentUsdc = (): Address =>
  (env.USDC_ADDRESS ?? (env.SQUAD_CHAIN_ID === 84532 ? '0x036CbD53842c5426634e7929541ec2318f3dcf7e' : '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913')) as Address;

/** Redirects an AI app may ask for: https anywhere, or http only on this machine (local clients). */
function allowedRedirect(uri: string) {
  try {
    const u = new URL(uri);
    if (u.hash) return false;
    if (u.protocol === 'https:') return true;
    return u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1');
  } catch {
    return false;
  }
}

async function issueAccess(address: string, connectionId: string) {
  return new SignJWT({ cid: connectionId })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(address)
    .setIssuer(API)
    .setAudience(MCP_RESOURCE)
    .setIssuedAt()
    .setExpirationTime(ACCESS_TTL)
    .sign(secret);
}

export type AgentAuth = { address: Address; connectionId: string; clientName: string };

/** Reads the MCP caller's bearer token. Null when there is none or it is no longer good (expired or revoked). */
export async function readAgent(req: FastifyRequest): Promise<AgentAuth | null> {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return null;
  try {
    const { payload } = await jwtVerify(header.slice(7), secret, { issuer: API, audience: MCP_RESOURCE, algorithms: ['HS256'] });
    const cid = payload.cid as string | undefined;
    if (!cid || !payload.sub) return null;
    const conn = await db.query.agentConnections.findFirst({
      where: and(eq(schema.agentConnections.id, cid), isNull(schema.agentConnections.revokedAt)),
      columns: { id: true, clientName: true, lastUsedAt: true },
    });
    if (!conn) return null;
    // Last used, at most once a minute so busy agents don't write on every call.
    if (!conn.lastUsedAt || Date.now() - conn.lastUsedAt.getTime() > 60_000) {
      void db.update(schema.agentConnections).set({ lastUsedAt: new Date() }).where(eq(schema.agentConnections.id, cid)).catch(() => {});
    }
    return { address: payload.sub as Address, connectionId: conn.id, clientName: conn.clientName };
  } catch {
    return null;
  }
}

const usdcUnits = z.string().regex(/^\d{1,20}$/, 'must be USDC base units');
const hexText = (max: number) => z.string().max(max).regex(/^0x[0-9a-fA-F]*$/, 'must be hex');
const uint48 = z.number().int().min(0).max(2 ** 48 - 1);

/** PUT /v1/me/agent-limits: the caps and the spend permission the wallet signed for them. */
export const agentLimitsBody = z.object({
  perTrade: usdcUnits,
  daily: usdcUnits,
  permission: z.object({
    signature: hexText(20_000).refine((v) => v.length > 2 && v.length % 2 === 0, 'must be a signature'),
    permissionHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/, 'must be a 32-byte hash'),
    chainId: z.number().int(),
    permission: z.object({
      account: addressString,
      spender: addressString,
      token: addressString,
      allowance: usdcUnits,
      period: uint48,
      start: uint48,
      end: uint48,
      salt: z.string().regex(/^(0x[0-9a-fA-F]{1,64}|\d{1,78})$/),
      extraData: hexText(2_000).refine((v) => v.length % 2 === 0, 'must be whole bytes'),
    }),
  }),
});
export type AgentLimitsBody = z.infer<typeof agentLimitsBody>;

/**
 * What is wrong with these limits before any chain call, or null. The permission must be this person's,
 * for Stokd's spender, in USDC, per day, matching the daily cap, on the squad chain, and live now.
 */
export function limitsProblem(
  b: AgentLimitsBody,
  ctx: { address: string; spender: string; usdc: string; squadChainId: number; rpcChainId: number; nowS: number },
): HttpError | null {
  const p = b.permission.permission;
  const bad = (message: string) => new HttpError(422, 'bad_permission', message);
  if (p.account.toLowerCase() !== ctx.address.toLowerCase()) return bad('That permission is for another wallet.');
  if (p.spender.toLowerCase() !== ctx.spender.toLowerCase()) return bad('That permission is not for Stokd.');
  if (p.token.toLowerCase() !== ctx.usdc.toLowerCase()) return bad('That permission is not in USDC.');
  if (p.period !== 86_400) return bad('The cap must reset daily.');
  if (p.allowance !== b.daily) return bad('The signed daily cap doesn’t match.');
  // Agents spend inside squads, so the permission lives on the squad chain, and the RPC it's verified against
  // must be that same chain. (Base mainnet; Base Sepolia only while squads are being tested.)
  if (b.permission.chainId !== ctx.squadChainId || ctx.rpcChainId !== ctx.squadChainId) return bad('That permission is for another network.');
  if (p.end <= p.start || p.end <= ctx.nowS) return bad('That permission has already ended.');
  if (p.start > ctx.nowS + 3600) return bad('That permission doesn’t start yet.');
  if (BigInt(b.perTrade) <= 0n || BigInt(b.perTrade) > BigInt(b.daily)) {
    return new HttpError(422, 'bad_limits', 'Per buy must be above $0 and no more than the daily cap.');
  }
  if (BigInt(p.allowance) >= 2n ** 160n) return bad('That permission’s cap is out of range.');
  return null;
}

/** The 401 that tells an MCP client where to sign in. */
export function challenge(reply: FastifyReply, error?: 'invalid_token') {
  const extra = error ? `, error="${error}"` : '';
  return reply
    .code(401)
    .header('www-authenticate', `Bearer resource_metadata="${RESOURCE_METADATA_URL}"${extra}`)
    .send({ error: 'unauthorized', message: 'Connect your Stokd account to use this.' });
}

const oauthError = (reply: FastifyReply, status: number, error: string, description: string) =>
  reply.code(status).header('cache-control', 'no-store').send({ error, error_description: description });

export async function agentRoutes(app: FastifyInstance) {
  // OAuth's token and registration requests arrive form-encoded.
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_req, body, done) => {
    done(null, Object.fromEntries(new URLSearchParams(body as string)));
  });

  // ------------------------------------------------------------------ discovery

  const resourceMetadata = () => ({
    resource: MCP_RESOURCE,
    authorization_servers: [API],
    bearer_methods_supported: ['header'],
    resource_name: 'Stokd',
    resource_documentation: `${env.APP_URL}/agents`,
  });
  app.get('/.well-known/oauth-protected-resource', async () => resourceMetadata());
  app.get('/.well-known/oauth-protected-resource/mcp', async () => resourceMetadata());

  app.get('/.well-known/oauth-authorization-server', async () => ({
    issuer: API,
    authorization_endpoint: `${API}/oauth/authorize`,
    token_endpoint: `${API}/oauth/token`,
    registration_endpoint: `${API}/oauth/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: ['stokd'],
    service_documentation: `${env.APP_URL}/agents`,
  }));

  // ------------------------------------------------------------------ registration

  app.post('/oauth/register', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
    const body = z
      .object({ redirect_uris: z.array(z.string().max(500)).min(1).max(5), client_name: z.string().trim().max(80).optional() })
      .safeParse(req.body);
    if (!body.success) return oauthError(reply, 400, 'invalid_client_metadata', 'redirect_uris is required');
    const bad = body.data.redirect_uris.find((u) => !allowedRedirect(u));
    if (bad) return oauthError(reply, 400, 'invalid_redirect_uri', `Not an allowed redirect: ${bad}`);
    const id = `stk_${token(18)}`;
    // Shown on the consent page ("{name} wants to use your Stokd"). No control, zero-width or direction-flipping
    // characters, which exist in a name only to disguise it.
    const name =
      (body.data.client_name ?? '')
        .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 60) || 'AI app';
    await db.insert(schema.oauthClients).values({ id, name, redirectUris: body.data.redirect_uris });
    return reply.code(201).send({
      client_id: id,
      client_name: name,
      redirect_uris: body.data.redirect_uris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      client_id_issued_at: Math.floor(Date.now() / 1000),
    });
  });

  // ------------------------------------------------------------------ authorize: hand off to the website

  const authorizeQuery = z.object({
    response_type: z.literal('code'),
    client_id: z.string().max(80),
    redirect_uri: z.string().max(500),
    code_challenge: pkceChallenge,
    code_challenge_method: z.literal('S256'),
    state: z.string().max(500).optional(),
    scope: z.string().max(200).optional(),
    resource: z.string().max(500).optional(),
  });

  async function checkClient(clientId: string, redirectUri: string) {
    const client = await db.query.oauthClients.findFirst({ where: eq(schema.oauthClients.id, clientId) });
    if (!client) return { client: null, error: 'Unknown app. Remove the Stokd connector and add it again.' };
    if (!client.redirectUris.includes(redirectUri)) return { client: null, error: 'That redirect is not registered for this app.' };
    return { client, error: null };
  }

  app.get('/oauth/authorize', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
    const q = authorizeQuery.safeParse(req.query);
    if (!q.success) return reply.code(400).type('text/plain').send('This connect link is incomplete or uses an unsupported method.');
    const found = await checkClient(q.data.client_id, q.data.redirect_uri);
    // Never redirect to an unverified address: show the problem instead.
    if (!found.client) return reply.code(400).type('text/plain').send(found.error);
    const params = new URLSearchParams({
      client_id: q.data.client_id,
      redirect_uri: q.data.redirect_uri,
      code_challenge: q.data.code_challenge,
      ...(q.data.state ? { state: q.data.state } : {}),
    });
    return reply.redirect(`${env.APP_URL}/connect?${params}`, 302);
  });

  // The /connect page asks what it is approving (the app's name), then approves while signed in.
  app.get('/v1/oauth/client', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const q = parse(z.object({ client_id: z.string().max(80), redirect_uri: z.string().max(500) }), req.query);
    const found = await checkClient(q.client_id, q.redirect_uri);
    if (!found.client) throw new HttpError(400, 'bad_client', found.error);
    return { name: found.client.name, redirectHost: new URL(q.redirect_uri).host };
  });

  app.post('/v1/oauth/approve', { preHandler: requireAuth, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const b = parse(
      z.object({ client_id: z.string().max(80), redirect_uri: z.string().max(500), code_challenge: pkceChallenge, state: z.string().max(500).optional() }),
      req.body,
    );
    const found = await checkClient(b.client_id, b.redirect_uri);
    if (!found.client) throw new HttpError(400, 'bad_client', found.error);
    const code = token();
    await db.delete(schema.oauthCodes).where(lt(schema.oauthCodes.expiresAt, new Date()));
    await db.insert(schema.oauthCodes).values({
      codeHash: sha(code),
      clientId: b.client_id,
      address: req.address,
      redirectUri: b.redirect_uri,
      codeChallenge: b.code_challenge,
      expiresAt: new Date(Date.now() + CODE_TTL_MS),
    });
    // Approving an AI app hands it the account to read (and, with limits signed, to buy within): logged and alerted
    // like a sign-in, under the name the app registered with.
    const meta = requestMeta(req);
    await recordSecurityEvent(req.address, 'agent_connected', meta, found.client.name);
    alertAccount(req.address, 'agent_connected', meta, sha(code), found.client.name);
    const target = new URL(b.redirect_uri);
    target.searchParams.set('code', code);
    if (b.state) target.searchParams.set('state', b.state);
    target.searchParams.set('iss', API);
    return { redirect: target.toString() };
  });

  // ------------------------------------------------------------------ token

  app.post('/oauth/token', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
    const grant = (req.body as { grant_type?: unknown } | undefined)?.grant_type;
    if (grant !== 'authorization_code' && grant !== 'refresh_token') {
      return oauthError(reply, 400, 'unsupported_grant_type', 'Use authorization_code or refresh_token');
    }
    // Every field a plain string of sane length: a JSON body could otherwise hand us arrays or objects.
    const parsed = tokenBody.safeParse(req.body);
    if (!parsed.success) return oauthError(reply, 400, 'invalid_request', 'Missing or malformed parameters');
    const body = parsed.data;

    if (body.grant_type === 'authorization_code') {
      const { code, code_verifier: verifier, redirect_uri: redirectUri, client_id: clientId } = body;
      // Single use: take it out first so a replay finds nothing.
      const [row] = await db
        .delete(schema.oauthCodes)
        .where(and(eq(schema.oauthCodes.codeHash, sha(code)), gt(schema.oauthCodes.expiresAt, new Date())))
        .returning();
      if (!row || row.clientId !== clientId || row.redirectUri !== redirectUri) return oauthError(reply, 400, 'invalid_grant', 'Code is invalid or expired');
      const challengeOf = createHash('sha256').update(verifier).digest('base64url');
      const a = Buffer.from(challengeOf);
      const b = Buffer.from(row.codeChallenge);
      if (a.length !== b.length || !timingSafeEqual(a, b)) return oauthError(reply, 400, 'invalid_grant', 'PKCE check failed');

      const client = await db.query.oauthClients.findFirst({ where: eq(schema.oauthClients.id, clientId), columns: { name: true } });
      const refresh = token();
      const [conn] = await db
        .insert(schema.agentConnections)
        .values({ address: row.address, clientId, clientName: client?.name ?? 'AI app', refreshHash: sha(refresh), lastUsedAt: new Date() })
        .returning({ id: schema.agentConnections.id });
      return reply.header('cache-control', 'no-store').send({
        access_token: await issueAccess(row.address, conn!.id),
        token_type: 'Bearer',
        expires_in: ACCESS_TTL_S,
        refresh_token: refresh,
        scope: 'stokd',
      });
    }

    if (body.grant_type === 'refresh_token') {
      const { refresh_token: refresh, client_id: clientId } = body;
      // Rotate in one conditional update: the old refresh token stops working, and two requests racing
      // with the same token can't both mint a live one.
      const next = token();
      const [conn] = await db
        .update(schema.agentConnections)
        .set({ refreshHash: sha(next), lastUsedAt: new Date() })
        .where(
          and(
            eq(schema.agentConnections.refreshHash, sha(refresh)),
            isNull(schema.agentConnections.revokedAt),
            ...(clientId ? [eq(schema.agentConnections.clientId, clientId)] : []),
          ),
        )
        .returning();
      if (!conn) return oauthError(reply, 400, 'invalid_grant', 'This connection was removed. Connect Stokd again.');
      return reply.header('cache-control', 'no-store').send({
        access_token: await issueAccess(conn.address, conn.id),
        token_type: 'Bearer',
        expires_in: ACCESS_TTL_S,
        refresh_token: next,
        scope: 'stokd',
      });
    }

  });

  // ------------------------------------------------------------------ the person's Agents page

  app.register(async (authed) => {
    authed.addHook('preHandler', requireAuth);

    authed.get('/v1/me/agents', async (req) => {
      const [connections, limits] = await Promise.all([
        db
          .select({
            id: schema.agentConnections.id,
            name: schema.agentConnections.clientName,
            createdAt: schema.agentConnections.createdAt,
            lastUsedAt: schema.agentConnections.lastUsedAt,
          })
          .from(schema.agentConnections)
          .where(and(eq(schema.agentConnections.address, req.address), isNull(schema.agentConnections.revokedAt)))
          .orderBy(desc(schema.agentConnections.createdAt)),
        db.query.agentLimits.findFirst({ where: eq(schema.agentLimits.address, req.address) }),
      ]);
      return {
        mcpUrl: MCP_RESOURCE,
        spender: agentSpender,
        token: agentUsdc(),
        chainId: env.SQUAD_CHAIN_ID,
        connections,
        limits: limits
          ? { perTrade: limits.perTrade, daily: limits.daily, chainId: limits.chainId, permissionHash: limits.permissionHash, updatedAt: limits.updatedAt, permission: limits.permission }
          : null,
      };
    });

    authed.delete('/v1/me/agents/:id', async (req, reply) => {
      const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
      const gone = await db
        .update(schema.agentConnections)
        .set({ revokedAt: new Date() })
        .where(and(eq(schema.agentConnections.id, id), eq(schema.agentConnections.address, req.address), isNull(schema.agentConnections.revokedAt)))
        .returning({ name: schema.agentConnections.clientName });
      if (gone[0]) await recordSecurityEvent(req.address, 'agent_disconnected', requestMeta(req), gone[0].name);
      return reply.code(204).send();
    });

    // Saves the limits after the person signed the spend permission in their wallet.
    authed.put('/v1/me/agent-limits', async (req) => {
      await assertCanTrade(req, 'agents');
      if (!agentSpender) throw new HttpError(503, 'agents_off', 'Agent buying isn’t switched on for this server yet.');
      const b = parse(agentLimitsBody, req.body);
      const p = b.permission.permission;
      const problem = limitsProblem(b, {
        address: req.address,
        spender: agentSpender,
        usdc: agentUsdc(),
        squadChainId: env.SQUAD_CHAIN_ID,
        rpcChainId: publicClient.chain.id,
        nowS: Math.floor(Date.now() / 1000),
      });
      if (problem) throw problem;

      // Rebuild the struct the wallet signed, recompute its EIP-712 hash (checked against the client's
      // permissionHash and SpendPermissionManager.getHash), and check the signature is the account's.
      let check: Awaited<ReturnType<typeof verifySpendPermission>>;
      try {
        check = await verifySpendPermission({
          permission: {
            account: p.account as Address,
            spender: p.spender as Address,
            token: p.token as Address,
            allowance: BigInt(p.allowance),
            period: p.period,
            start: p.start,
            end: p.end,
            salt: BigInt(p.salt),
            extraData: p.extraData as Hex,
          },
          signature: b.permission.signature as Hex,
          claimedHash: b.permission.permissionHash as Hex,
        });
      } catch (err) {
        req.log.warn({ err }, 'spend permission check failed');
        throw new HttpError(503, 'chain_unavailable', 'Couldn’t check that permission on Base right now. Try again.');
      }
      if (!check.ok) {
        if (check.reason === 'invalid_signature') throw new HttpError(400, 'invalid_signature', 'That permission wasn’t signed by this wallet.');
        if (check.reason === 'revoked') throw new HttpError(422, 'bad_permission', 'That permission was revoked.');
        throw new HttpError(400, 'invalid_signature', 'That permission doesn’t match what was signed.');
      }

      const row = {
        perTrade: b.perTrade,
        daily: b.daily,
        chainId: env.SQUAD_CHAIN_ID,
        permission: b.permission as unknown as Record<string, unknown>,
        permissionHash: check.hash,
        updatedAt: new Date(),
      };
      await db.insert(schema.agentLimits).values({ address: req.address, ...row }).onConflictDoUpdate({ target: schema.agentLimits.address, set: row });
      return { saved: true };
    });

    // After the person revoked the spend permission in their wallet, forget the limits.
    authed.delete('/v1/me/agent-limits', async (req, reply) => {
      await db.delete(schema.agentLimits).where(eq(schema.agentLimits.address, req.address));
      return reply.code(204).send();
    });
  });
}
