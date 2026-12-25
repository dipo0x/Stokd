/**
 * The price floor the quote key signs for a buy that spends money pooled or granted by other people (Squad.fill,
 * Allowance.buy). The router's own quote is never enough on its own here: a manipulated or thin route could quote
 * a floor far below fair value, and the signature would let the contract accept it with everyone's money.
 *
 * So the floor is checked against Stokd's independent reference price (routable.ts independentReference):
 *  - With no reference (a slow or missing price source), nothing is signed: this fails closed.
 *  - A quote whose own output is already worse than the reference allows is refused.
 *  - The signed floor is the higher of the router's minOut and fair value less the route tolerance and slippage.
 *
 * A personal trade (the person's own money, their own wallet) keeps the softer check in routes/trade.ts.
 */
import { HttpError } from '../http.js';
import { independentReference } from './routable.js';
import { tolerancePct } from './session.js';

/** The most slippage a signed floor allows, in basis points. */
export const SIGNED_MAX_SLIPPAGE_BPS = 200;
/** How long to wait for the reference price before refusing to sign. */
const REFERENCE_WAIT_MS = 8_000;

type Stock = { address: string; symbol: string; decimals: number; priceFeed: string | null; multiplier: number };
type Quoted = { amountIn: string; amountOut: string; minOut: string };

/**
 * The floor for `quote` (USDC in, 6 dp; stock out, `decimals`) against `reference` USD per token, allowing
 * `worstFrac` below fair value at most. Pure, for tests. Throws 422 when the quote itself is under that.
 */
export function floorFor(quote: Quoted, decimals: number, reference: number, worstFrac: number): bigint {
  if (!(reference > 0) || !Number.isFinite(reference)) throw new HttpError(503, 'no_reference', 'Stokd can’t confirm this stock’s price right now. Try again in a minute.');
  // Tokens (base units) that amountIn buys at fair value: amountIn / 1e6 / reference * 10^decimals, in integers
  // with the reference at 1e8 precision.
  const refScaled = BigInt(Math.round(reference * 1e8));
  if (refScaled <= 0n) throw new HttpError(503, 'no_reference', 'Stokd can’t confirm this stock’s price right now. Try again in a minute.');
  const fairOut = (BigInt(quote.amountIn) * 10n ** BigInt(decimals) * 100n) / refScaled;
  const worstBps = BigInt(Math.ceil(worstFrac * 10_000));
  const refFloor = (fairOut * (10_000n - worstBps)) / 10_000n;
  if (BigInt(quote.amountOut) < refFloor) {
    throw new HttpError(422, 'price_off', 'This amount would trade far from the stock’s price. Try a smaller one.');
  }
  const minOut = BigInt(quote.minOut);
  return minOut > refFloor ? minOut : refFloor;
}

/** The floor to sign for `quote` of `stock`, bought with `slippageBps` allowed. Fails closed without a reference. */
export async function signedFloor(stock: Stock, quote: Quoted, slippageBps: number): Promise<bigint> {
  if (slippageBps > SIGNED_MAX_SLIPPAGE_BPS) throw new HttpError(400, 'invalid_request', `Slippage can be at most ${SIGNED_MAX_SLIPPAGE_BPS / 100}% here`);
  const reference = await Promise.race([
    independentReference(stock),
    new Promise<null>((r) => setTimeout(() => r(null), REFERENCE_WAIT_MS).unref?.()),
  ]).catch(() => null);
  if (reference == null) throw new HttpError(503, 'no_reference', 'Stokd can’t confirm this stock’s price right now. Try again in a minute.');
  return floorFor(quote, stock.decimals, reference, tolerancePct() / 100 + slippageBps / 10_000);
}
