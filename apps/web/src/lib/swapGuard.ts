/**
 * The last line of defence before the wallet signs for a buy or sell. Ported from the mobile app
 * (apps/mobile/src/lib/swapGuard.ts); keep the two in step.
 *
 * Our backend builds the calls the wallet signs (approve, then swap). If it ever had a bug or were
 * hacked, it could ask for something else: a transfer to someone's address, an approval for an
 * attacker, tokens delivered elsewhere. This file checks the calls against values written into the app
 * itself, never against anything the server says about itself, and refuses on any difference.
 *
 * Two routers are known, each pinned by address: Velora (ParaSwap) and KyberSwap. A swap is accepted
 * only when ALL of this holds:
 *   - exactly two calls: `approve` on the token being sold, then one call to that same known router
 *   - the approval names the router and exactly the amount being sold
 *   - neither call sends ETH
 *   - the router call is the one swap function this app knows for that router (Velora
 *     `swapExactAmountIn`, Kyber `swap`), between USDC and the chosen stock, for exactly that amount
 *   - the tokens come back to the person's own wallet
 *   - the minimum output is no worse than the quote the person saw
 *   - any fee is within a small cap, and there is no permit
 *   - for Kyber: no partial fill and no extra ETH flag (they change what "minimum output" means)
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
/**
 * KyberSwap MetaAggregationRouterV2 on Base. The `routerAddress` in every live KyberSwap answer checked
 * (22 Nov 2026), labelled "KyberSwap: Meta Aggregation Router v2" on Basescan, verified source on Sourcify.
 */
const KYBER_ROUTER = '0x6131B5fae19EA4f9D964eAc0408E4408b66337b5'.toLowerCase();
const ZERO = '0x0000000000000000000000000000000000000000';
/** Velora's default partner fee is 1 bp. Anything above 0.10% is refused, on either router. */
const MAX_FEE_BPS = 10n;
/** Looser slippage than this is never signed, whatever the server says. */
const MAX_SLIPPAGE_BPS = 300;

const swapAbi = parseAbi([
  'function swapExactAmountIn(address executor, (address srcToken, address destToken, uint256 fromAmount, uint256 toAmount, uint256 quotedAmount, bytes32 metadata, address beneficiary) swapData, uint256 partnerAndFee, bytes permit, bytes executorData)',
]);

/** KyberSwap MetaAggregationRouterV2 `swap(SwapExecutionParams)`, selector 0xe21fd0e9, from its verified source. */
const kyberAbi = parseAbi([
  'struct SwapDescriptionV2 { address srcToken; address dstToken; address[] srcReceivers; uint256[] srcAmounts; address[] feeReceivers; uint256[] feeAmounts; address dstReceiver; uint256 amount; uint256 minReturnAmount; uint256 flags; bytes permit; }',
  'struct SwapExecutionParams { address callTarget; address approveTarget; bytes targetData; SwapDescriptionV2 desc; bytes clientData; }',
  'function swap(SwapExecutionParams execution) payable returns (uint256 returnAmount, uint256 gasUsed)',
]);
/** Kyber router flags: partial fill, extra ETH, fee taken from the output, fee given in bps. */
const K_PARTIAL_FILL = 0x01n;
const K_EXTRA_ETH = 0x02n;
const K_FEE_ON_DST = 0x40n;
const K_FEE_IN_BPS = 0x80n;

export type GuardedCall = { to: string; data: string; value?: string };
export type GuardedQuote = {
  side: 'buy' | 'sell';
  amountIn: string;
  amountOut: string;
  minOut: string;
  slippageBps: number;
  /** Which router the server says built it. Checked against the call target, never trusted on its own. */
  router?: 'velora' | 'kyber';
};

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

type Want = { sellToken: string; buyToken: string; amountIn: bigint; minOut: bigint; taker: string };

function checkVelora(data: string, w: Want) {
  let call;
  try {
    call = decodeFunctionData({ abi: swapAbi, data: data as Hex });
  } catch {
    return fail('second call is not a swap this app knows');
  }
  const [, swap, partnerAndFee, permit] = call.args;
  if (!same(swap.srcToken, w.sellToken)) fail('swap sells a different token');
  if (!same(swap.destToken, w.buyToken)) fail('swap buys a different token');
  if (swap.fromAmount !== w.amountIn) fail('swap spends a different amount');
  // Velora treats the zero address as "whoever sent the call", which is the person's own wallet.
  if (!same(swap.beneficiary, ZERO) && !same(swap.beneficiary, w.taker)) fail('swap pays someone else');
  if (swap.toAmount < w.minOut) fail('swap accepts less than the minimum shown');
  if ((partnerAndFee & 0x3fffn) > MAX_FEE_BPS) fail('swap carries a fee above the limit');
  if (permit !== '0x') fail('swap carries an unexpected permit');
}

function checkKyber(data: string, w: Want) {
  let call;
  try {
    call = decodeFunctionData({ abi: kyberAbi, data: data as Hex });
  } catch {
    return fail('second call is not a swap this app knows');
  }
  const { desc } = call.args[0];
  if (!same(desc.srcToken, w.sellToken)) fail('swap sells a different token');
  if (!same(desc.dstToken, w.buyToken)) fail('swap buys a different token');
  if (desc.amount !== w.amountIn) fail('swap spends a different amount');
  if (desc.srcAmounts.reduce((a, b) => a + b, 0n) > w.amountIn) fail('swap spends a different amount');
  // Stokd always names the wallet itself as the receiver.
  if (!same(desc.dstReceiver, w.taker)) fail('swap pays someone else');
  if (desc.minReturnAmount < w.minOut || desc.minReturnAmount <= 0n) fail('swap accepts less than the minimum shown');
  if (desc.flags & (K_PARTIAL_FILL | K_EXTRA_ETH)) fail('swap uses an option this app does not allow');
  if (desc.feeReceivers.length || desc.feeAmounts.length) {
    if (desc.feeReceivers.length !== desc.feeAmounts.length) fail('swap carries a fee above the limit');
    const total = desc.feeAmounts.reduce((a, b) => a + b, 0n);
    const base = desc.flags & K_FEE_ON_DST ? desc.minReturnAmount : desc.amount;
    const bps = desc.flags & K_FEE_IN_BPS ? total : base > 0n ? (total * 10_000n + base - 1n) / base : 10_000n;
    if (bps > MAX_FEE_BPS) fail('swap carries a fee above the limit');
  }
  if (desc.permit !== '0x') fail('swap carries an unexpected permit');
}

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

  // Which router: from the call target, which must be one this app knows. The server's label must agree.
  const router = same(swap.to, ROUTER) ? ROUTER : same(swap.to, KYBER_ROUTER) ? KYBER_ROUTER : fail('swap goes to an unknown contract');
  const kind = router === KYBER_ROUTER ? 'kyber' : 'velora';
  if (quote.router && quote.router !== kind) fail('quote is from a different router');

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
  if (!same(spender, router)) fail('approval is for an unknown address');
  if (allowance !== amountIn) fail('approval is for a different amount');

  // 2. The swap itself, straight to that router.
  const want: Want = { sellToken, buyToken, amountIn, minOut, taker };
  if (kind === 'kyber') checkKyber(swap.data, want);
  else checkVelora(swap.data, want);
}
