/**
 * Is a router's price for a stock token believable? Pure logic, no network: the background scan
 * (routable.ts) and the trade endpoints feed it numbers.
 *
 * Router USD figures for these tokens are unreliable (KyberSwap valued $25 of BACc at $17.77), so a quote
 * is judged only by the price it implies per token against Stokd's own reference (market/prices.ts), and
 * when there is no reference, only by whether both routers agree with each other.
 */
export type Router = 'velora' | 'kyber';

/**
 * A $25 buy may cost at most this much more (or less) per token than fair value to count as a market, while US
 * shares trade. While they don't, the scan passes a wider tolerance (market/session.ts).
 */
export const ROUTE_TOLERANCE = 0.03;

/** USD paid (buy) or received (sell) per whole token, from base-unit amounts. Null when it can't be worked out. */
export function impliedUsdPerToken(q: { side: 'buy' | 'sell'; amountIn: string; amountOut: string }, tokenDecimals: number): number | null {
  const usdc = Number(q.side === 'buy' ? q.amountIn : q.amountOut) / 1e6;
  const tokens = Number(q.side === 'buy' ? q.amountOut : q.amountIn) / 10 ** tokenDecimals;
  if (!(usdc > 0) || !(tokens > 0)) return null;
  const v = usdc / tokens;
  return Number.isFinite(v) ? v : null;
}

/** |a / b - 1|: how far apart two prices are, as a fraction. */
export const apart = (a: number, b: number) => Math.abs(a / b - 1);

export type RouteVerdict =
  /** Offered: these routers quoted within tolerance. `check` says what they were checked against. */
  | { ok: true; via: Router[]; check: 'reference' | 'routers_agree'; usdPerToken: number }
  /** Not offered. `quoted` are the routers that answered at all (so the token is "marked", not hidden). */
  | { ok: false; reason: 'no_quote' | 'off_reference' | 'unconfirmed' | 'routers_disagree'; quoted: Router[] };

/**
 * The verdict for one token from each router's implied USD per token (null = no quote) and the reference
 * USD per token (null = Stokd has none).
 *  - With a reference: every router within `tolerance` of it is accepted (ROUTE_TOLERANCE unless the caller
 *    widens it while the reference is a closed market's last sale).
 *  - Without one: accepted only when both routers quoted and agree within ROUTE_TOLERANCE.
 */
export function judgeRoute(prices: Partial<Record<Router, number | null>>, reference: number | null, tolerance = ROUTE_TOLERANCE): RouteVerdict {
  const quoted = (Object.entries(prices) as [Router, number | null][])
    .filter((e): e is [Router, number] => typeof e[1] === 'number' && Number.isFinite(e[1]) && e[1] > 0)
    .sort(([, a], [, b]) => a - b); // cheapest per token first
  const routers = quoted.map(([r]) => r);
  if (quoted.length === 0) return { ok: false, reason: 'no_quote', quoted: [] };

  if (reference != null && reference > 0) {
    const within = quoted.filter(([, p]) => apart(p, reference) <= tolerance);
    if (within.length === 0) return { ok: false, reason: 'off_reference', quoted: routers };
    return { ok: true, via: within.map(([r]) => r), check: 'reference', usdPerToken: within[0]![1] };
  }

  if (quoted.length < 2) return { ok: false, reason: 'unconfirmed', quoted: routers };
  const [[, a], [, b]] = quoted as [[Router, number], [Router, number]];
  if (apart(a, b) > ROUTE_TOLERANCE) return { ok: false, reason: 'routers_disagree', quoted: routers };
  return { ok: true, via: routers, check: 'routers_agree', usdPerToken: a };
}

/**
 * A trade (any size) is refused when its price per token is this much worse than the reference: a thin
 * route can "fill" a large buy at many times fair value (Kyber quoted $25M of NIOc at ~$1,950 a token).
 */
export const TRADE_MAX_WORSE = 0.15;

/**
 * Price impact of a quote versus the reference, in percent, negative when the person gets less than fair
 * value (the same sign the apps already show). Null without a reference.
 */
export function impactVsReference(usdPerToken: number | null, side: 'buy' | 'sell', reference: number | null): number | null {
  if (usdPerToken == null || reference == null || !(reference > 0)) return null;
  // Buying: paying more per token is worse. Selling: receiving less per token is worse.
  return side === 'buy' ? (reference / usdPerToken - 1) * 100 : (usdPerToken / reference - 1) * 100;
}
