/**
 * Who may trade, decided on the server for every endpoint that builds a trade.
 *
 * Every stock token Stokd routes to (Coinbase B20, Ondo, Backpack, xStocks) is offered under Regulation S:
 * never to US persons. The hackathon also excludes "projects that enable trading for US users". So a trade
 * needs all three of:
 *
 *   1. a declared country of residence that is allowed for that route,
 *   2. an explicit "I am not a US person" confirmation (users.notUsPersonAt),
 *   3. a connection that does not come from a blocked country (GeoLite2 lookup of the client IP, local:
 *      no IP ever leaves the server).
 *
 * The IP check is skipped only for AI agents (route 'agents'): they connect from their provider's servers,
 * which are mostly in the US, so the IP says nothing about the person. The declaration still applies.
 * A VPN can defeat an IP check; the declaration is the person's own legal statement, the IP check catches
 * the honest mistake and the obvious case. Unknown or private IPs (local development) pass the IP check.
 */
import { createRequire } from 'node:module';

import { eq } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';

import { db, schema } from '../db/client.js';
import { HttpError } from '../http.js';

const require = createRequire(import.meta.url);
const geoip = require('geoip-country') as { lookup(ip: string): { country: string } | null };

/** The US and its territories: Regulation S "US person" residence. */
export const US = new Set(['US', 'PR', 'GU', 'VI', 'AS', 'MP', 'UM']);
/** Comprehensively sanctioned or excluded by every issuer we route to. */
const SANCTIONED = new Set(['CU', 'IR', 'KP', 'SY', 'RU', 'BY', 'MM', 'VE']);
/** Ondo's own list on top (docs.ondo.finance/ondo-stocks/eligibility): Canada; individuals in Switzerland. */
const ONDO_EXTRA = new Set(['CA', 'CH']);

export type Route = 'base' | 'squads' | 'xstocks' | 'backpack' | 'ondo' | 'agents';
export const ROUTES: Route[] = ['base', 'squads', 'xstocks', 'backpack', 'ondo', 'agents'];

export type Reason = 'sign_in' | 'declare' | 'us_person' | 'country' | 'connection';

/** Blocked for this route when you live in (or connect from) `country`. */
export function blockedIn(country: string, route: Route): boolean {
  const c = country.toUpperCase();
  if (US.has(c) || SANCTIONED.has(c)) return true;
  return route === 'ondo' && ONDO_EXTRA.has(c);
}

/** ISO country of the connection, or null when unknown (private, local, unlisted). Uses Fastify's req.ip (trustProxy-aware). */
export function ipCountry(req: FastifyRequest): string | null {
  try {
    return geoip.lookup(req.ip)?.country ?? null;
  } catch {
    return null;
  }
}

export type Eligibility = {
  /** May trade on at least the Base route. */
  allowed: boolean;
  reason: Reason | null;
  /** Declared residence. */
  country: string | null;
  /** Where the connection comes from, when known. */
  ipCountry: string | null;
  /** The person has confirmed they are not a US person. */
  declared: boolean;
  /** Per route: may this person use it right now. */
  routes: Record<Route, boolean>;
};

/** Blocked as a place to live for every route: the US and its territories, and sanctioned countries. */
export function residenceBlocked(country: string): boolean {
  return blockedIn(country, 'base');
}

/** Why this person may not trade on `route`, or null when they may. Pure: `ip` is the connection's country. */
export function decide(user: { country: string | null; notUsPersonAt: Date | null } | null, ip: string | null, route: Route): Reason | null {
  if (!user) return 'sign_in';
  if (!user.country || !user.notUsPersonAt) return 'declare';
  if (US.has(user.country)) return 'us_person';
  if (blockedIn(user.country, route)) return 'country';
  if (route !== 'agents' && ip && blockedIn(ip, route)) return 'connection';
  return null;
}

async function userFor(address: string | undefined) {
  if (!address) return null;
  const u = await db.query.users.findFirst({
    columns: { country: true, notUsPersonAt: true },
    where: eq(schema.users.address, address.toLowerCase()),
  });
  return u ?? null;
}

/** The full picture for the apps (GET /v1/me/eligibility). */
export async function eligibility(req: FastifyRequest): Promise<Eligibility> {
  const user = await userFor(req.address);
  const ip = ipCountry(req);
  const routes = Object.fromEntries(ROUTES.map((r) => [r, decide(user, ip, r) === null])) as Record<Route, boolean>;
  return {
    allowed: routes.base,
    reason: decide(user, ip, 'base'),
    country: user?.country ?? null,
    ipCountry: ip,
    declared: !!user?.notUsPersonAt,
    routes,
  };
}

export const MESSAGES: Record<Reason, string> = {
  sign_in: 'Sign in to trade.',
  declare: 'Confirm where you live and that you are not a US person before trading.',
  us_person: 'Tokenized stocks are not available to US persons.',
  country: 'Tokenized stocks on this route are not available where you live.',
  connection: 'Trading is not available from your current location.',
};

/**
 * Throws 451 region_restricted (with `reason` in the message key) unless this signed-in person may trade on
 * `route`. Call it first thing in every handler that builds, quotes for execution, or records a trade.
 */
export async function assertCanTrade(req: FastifyRequest, route: Route): Promise<void> {
  const reason = decide(await userFor(req.address), route === 'agents' ? null : ipCountry(req), route);
  if (reason) throw new HttpError(451, reason === 'declare' ? 'residence_required' : 'region_restricted', MESSAGES[reason], { reason });
}

/**
 * The declaration alone (no IP check) for a wallet address: for callers that are not the person's own
 * connection, like the paymaster proxy (the wallet, not the app, calls it). Null when they may trade.
 */
export async function declaredReason(address: string, route: Route): Promise<Reason | null> {
  return decide(await userFor(address), null, route);
}
