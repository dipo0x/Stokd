/**
 * The last line of defence before the wallet signs for a buy or sell. Ported from the mobile app
 * (apps/mobile/src/lib/swapGuard.ts); keep the two in step.
 *
 * Our backend builds the calls the wallet signs (approve, then swap). If it ever had a bug or were
 * hacked, it could ask for something else: a transfer to someone's address, an approval for an
 * attacker, tokens delivered elsewhere. This file checks the calls against values written into the app
 * itself, never against anything the server says about itself, and refuses on any difference.
 *
 * A swap is accepted only when ALL of this holds:
 *   - exactly two calls: `approve` on the token being sold, then one call to Velora's router
 *   - the approval names the router and exactly the amount being sold
 *   - neither call sends ETH
 *   - the router call is `swapExactAmountIn` between USDC and the chosen stock, for exactly that amount
 *   - the tokens come back to the person's own wallet
 *   - the minimum output is no worse than the quote the person saw
 *   - the partner fee is within a small cap
 */
import { decodeFunctionData, erc20Abi, parseAbi, type Hex } from 'viem';

/** USDC on Base mainnet. */
const USDC = '0x833589fcd6edb6e08f4c7c32d4f71b54bdA02913'.toLowerCase();
/**
 * Velora (ParaSwap) Augustus V6.2 on Base. Matches the `tokenTransferProxy` and call target Velora's
 * API returned for every route checked, and has code on Base mainnet. If Velora ships a new version this
 * must be updated on purpose; until then trades refuse rather than trust the server.
 */
const ROUTER = '0x6A000F20005980200259B80c5102003040001068'.toLowerCase();
const ZERO = '0x0000000000000000000000000000000000000000';
/** Velora's default partner fee is 1 bp. Anything above 0.10% is refused. */
const MAX_FEE_BPS = 10n;
/** Looser slippage than this is never signed, whatever the server says. */
const MAX_SLIPPAGE_BPS = 300;

const swapAbi = parseAbi([
  'function swapExactAmountIn(address executor, (address srcToken, address destToken, uint256 fromAmount, uint256 toAmount, uint256 quotedAmount, bytes32 metadata, address beneficiary) swapData, uint256 partnerAndFee, bytes permit, bytes executorData)',
]);

export type GuardedCall = { to: string; data: string; value?: string };
export type GuardedQuote = { side: 'buy' | 'sell'; amountIn: string; amountOut: string; minOut: string; slippageBps: number };

export class UnsafeSwapError extends Error {
  constructor(readonly reason: string) {
    super('This trade was blocked because it did not match what you asked for. Nothing was sent.');
  }
}

const same = (a: string | undefined, b: string) => !!a && a.toLowerCase() === b.toLowerCase();
const fail = (reason: string): never => {
  console.warn(`[swap-guard] blocked: ${reason}`);
  throw new UnsafeSwapError(reason);
};
const big = (v: string | undefined, what: string) => {
  try {
    return BigInt(v ?? '0');
  } catch {
    return fail(`${what} is not a number`);
  }
};

/** Throws `UnsafeSwapError` unless the calls are exactly an honest swap for this person. */
export function assertSafeSwapCalls(input: {
  calls: GuardedCall[];
  quote: GuardedQuote;
  side: 'buy' | 'sell';
  /** The stock token being bought or sold. */
  stock: string;
  /** What the person is selling, in that token's base units. */
  amountIn: string;
  /** The person's own wallet address. */
  taker: string | null;
}) {
  const { calls, quote, side, stock, taker } = input;
  const amountIn = big(input.amountIn, 'amount');
  if (!taker) return fail('the signed-in wallet address is unknown');
  if (calls.length !== 2) return fail(`expected 2 calls, got ${calls.length}`);

  const sellToken = side === 'buy' ? USDC : stock.toLowerCase();
  const buyToken = side === 'buy' ? stock.toLowerCase() : USDC;

  // The quote the person is looking at.
  if (quote.side !== side) fail('quote is for the other direction');
  if (big(quote.amountIn, 'quote amount') !== amountIn) fail('quote amount differs from the amount entered');
  if (quote.slippageBps < 0 || quote.slippageBps > MAX_SLIPPAGE_BPS) fail('slippage is above the limit');
  const out = big(quote.amountOut, 'quote output');
  const minOut = big(quote.minOut, 'quote minimum');
  if (out <= 0n || minOut <= 0n) fail('quote has no output');
  if (minOut * 10_000n < out * (10_000n - BigInt(quote.slippageBps) - 50n)) fail('minimum output is looser than the slippage shown');

  const [approve, swap] = calls as [GuardedCall, GuardedCall];
  if (big(approve.value, 'approve value') !== 0n || big(swap.value, 'swap value') !== 0n) fail('a call sends ETH');

  // 1. approve(router, amountIn) on the token being sold.
  if (!same(approve.to, sellToken)) fail('approval is on the wrong token');
  let approval;
  try {
    approval = decodeFunctionData({ abi: erc20Abi, data: approve.data as Hex });
  } catch {
    return fail('first call is not an approval');
  }
  if (approval.functionName !== 'approve') return fail('first call is not an approval');
  const [spender, allowance] = approval.args as [string, bigint];
  if (!same(spender, ROUTER)) fail('approval is for an unknown address');
  if (allowance !== amountIn) fail('approval is for a different amount');

  // 2. The swap itself, straight to the router.
  if (!same(swap.to, ROUTER)) fail('swap goes to an unknown contract');
  let call;
  try {
    call = decodeFunctionData({ abi: swapAbi, data: swap.data as Hex });
  } catch {
    return fail('second call is not a swap this app knows');
  }
  const [, data, partnerAndFee, permit] = call.args;

  if (!same(data.srcToken, sellToken)) fail('swap sells a different token');
  if (!same(data.destToken, buyToken)) fail('swap buys a different token');
  if (data.fromAmount !== amountIn) fail('swap spends a different amount');
  // Velora treats the zero address as "whoever sent the call", which is the person's own wallet.
  if (!same(data.beneficiary, ZERO) && !same(data.beneficiary, taker)) fail('swap pays someone else');
  if (data.toAmount < minOut) fail('swap accepts less than the minimum shown');
  if ((partnerAndFee & 0x3fffn) > MAX_FEE_BPS) fail('swap carries a fee above the limit');
  if (permit !== '0x') fail('swap carries an unexpected permit');
}
