/**
 * KyberSwap's keyless aggregator API on Base, as a second router next to Velora. Pure parts only (no
 * network, no database), so the parsing and the safety checks can be unit-tested against real captured
 * responses. The calls themselves live in swap.ts.
 *
 * Why Kyber: it reaches liquidity Velora does not, notably a prop AMM ("fermi") that fills Coinbase stock
 * tokens with no public pool (BACc, UNHc, QCOMc and others), and quotes most minted tokens DexScreener misses.
 */
import { decodeFunctionData, parseAbi, type Address, type Hex } from 'viem';

/**
 * KyberSwap MetaAggregationRouterV2 on Base: the only contract a Kyber swap may approve or call.
 * Verified 22 Nov 2026: it is the `routerAddress` in every live /routes and /route/build answer, Basescan
 * labels it "KyberSwap: Meta Aggregation Router v2", and its verified source (Sourcify, contract
 * MetaAggregationRouterV2, deployed at block 2,949,589) has the `swap` function decoded below.
 * The apps pin the same address (swapGuard). A new router must be changed here on purpose.
 */
export const KYBER_ROUTER = '0x6131b5fae19ea4f9d964eac0408e4408b66337b5';
export const KYBER_API = 'https://aggregator-api.kyberswap.com/base/api/v1';
/** Sent as x-client-id and as the build's `source`, so Kyber can tell our traffic apart (and limits it less). */
export const KYBER_CLIENT_ID = 'stokd';

/** The one router function the build answer may call: `swap(SwapExecutionParams)`, selector 0xe21fd0e9. */
export const kyberSwapAbi = parseAbi([
  'struct SwapDescriptionV2 { address srcToken; address dstToken; address[] srcReceivers; uint256[] srcAmounts; address[] feeReceivers; uint256[] feeAmounts; address dstReceiver; uint256 amount; uint256 minReturnAmount; uint256 flags; bytes permit; }',
  'struct SwapExecutionParams { address callTarget; address approveTarget; bytes targetData; SwapDescriptionV2 desc; bytes clientData; }',
  'function swap(SwapExecutionParams execution) payable returns (uint256 returnAmount, uint256 gasUsed)',
]);

/** Router flags (MetaAggregationRouterV2): partial fills judge the output by ratio, and extra ETH means msg.value. */
const FLAG_PARTIAL_FILL = 0x01n;
const FLAG_REQUIRES_EXTRA_ETH = 0x02n;
const FLAG_FEE_ON_DST = 0x40n;
const FLAG_FEE_IN_BPS = 0x80n;
/** An integrator fee above 0.10% is refused (Stokd sets none; Kyber charges none unless asked). */
export const KYBER_MAX_FEE_BPS = 10n;

export type KyberHop = { pool: string; exchange: string; tokenIn: string; tokenOut: string };
/** Kyber's route as /routes returns it. Passed back to /route/build untouched, so unknown fields are kept. */
export type KyberRouteSummary = {
  tokenIn: string;
  amountIn: string;
  amountInUsd?: string;
  tokenOut: string;
  amountOut: string;
  amountOutUsd?: string;
  gasUsd?: string;
  l1FeeUsd?: string;
  extraFee?: { feeAmount?: string; chargeFeeBy?: string };
  route: KyberHop[][];
  [extra: string]: unknown;
};

export class KyberError extends Error {
  constructor(
    readonly kind: 'no_route' | 'rate_limited' | 'bad_answer' | 'unavailable',
    message: string,
  ) {
    super(message);
  }
}

/**
 * Reads a GET /routes answer. Throws KyberError('no_route') when Kyber has none, and 'bad_answer' for
 * anything that is not a plain route for exactly this pair and amount through the pinned router.
 */
export function parseKyberRoutes(
  status: number,
  body: unknown,
  want: { tokenIn: string; tokenOut: string; amountIn: bigint },
): KyberRouteSummary {
  const b = (body ?? {}) as { code?: number; message?: string; data?: { routeSummary?: KyberRouteSummary; routerAddress?: string } };
  if (status === 429) throw new KyberError('rate_limited', 'KyberSwap rate limit');
  // 4008 route not found, 4011 token not found, 4010/4009 amount problems: all "nothing to fill this".
  if (status === 400 && typeof b.code === 'number' && [4008, 4009, 4010, 4011].includes(b.code)) {
    throw new KyberError('no_route', b.message ?? 'route not found');
  }
  if (status >= 500) throw new KyberError('unavailable', `KyberSwap returned ${status}`);
  if (status !== 200 || b.code !== 0 || !b.data?.routeSummary) throw new KyberError('bad_answer', b.message ?? `KyberSwap returned ${status}`);
  const rs = b.data.routeSummary;
  if (!b.data.routerAddress || b.data.routerAddress.toLowerCase() !== KYBER_ROUTER) {
    throw new KyberError('bad_answer', 'KyberSwap named an unexpected router');
  }
  if (
    rs.tokenIn?.toLowerCase() !== want.tokenIn.toLowerCase() ||
    rs.tokenOut?.toLowerCase() !== want.tokenOut.toLowerCase() ||
    rs.amountIn !== want.amountIn.toString()
  ) {
    throw new KyberError('bad_answer', 'KyberSwap quoted a different trade');
  }
  if (!/^\d+$/.test(rs.amountOut ?? '') || BigInt(rs.amountOut) <= 0n) throw new KyberError('no_route', 'route has no output');
  if (!Array.isArray(rs.route) || rs.route.length === 0) throw new KyberError('no_route', 'empty route');
  // We never ask for a fee, so any fee in the answer is not ours.
  if (rs.extraFee?.feeAmount) throw new KyberError('bad_answer', 'KyberSwap added a fee');
  return rs;
}

/** The venues a Kyber route goes through ("fermi", "aero-cl", "uniswap-v4", ...), each once. */
export const kyberVenues = (rs: KyberRouteSummary) => [...new Set(rs.route.flat().map((h) => h.exchange))];

/** Gas and the L1 data fee in USD, when Kyber says. */
export function kyberGasUsd(rs: KyberRouteSummary): number | null {
  const gas = Number(rs.gasUsd);
  if (!Number.isFinite(gas)) return null;
  const l1 = Number(rs.l1FeeUsd);
  return gas + (Number.isFinite(l1) ? l1 : 0);
}

export type KyberBuild = { amountOut: string; data: Hex; routerAddress: string; transactionValue: string };

/**
 * Checks a POST /route/build answer before anything reaches a wallet, the same way the apps' swapGuard does:
 * the pinned router, no ETH, `swap` between exactly these tokens for exactly this amount, the output to the
 * person's own wallet, no fee, no permit, no partial fill, and a minimum no looser than the slippage asked.
 * Returns the minimum output the router will enforce.
 */
export function checkKyberBuild(
  build: KyberBuild,
  want: { srcToken: string; dstToken: string; amountIn: bigint; receiver: string; slippageBps: number },
): { minOut: bigint; amountOut: bigint } {
  if (build.routerAddress?.toLowerCase() !== KYBER_ROUTER) throw new KyberError('bad_answer', 'unexpected router');
  if (BigInt(build.transactionValue || '0') !== 0n) throw new KyberError('bad_answer', 'swap sends ETH');
  let call;
  try {
    call = decodeFunctionData({ abi: kyberSwapAbi, data: build.data });
  } catch {
    throw new KyberError('bad_answer', 'not a router swap this server knows');
  }
  const { desc } = call.args[0];
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  if (!same(desc.srcToken, want.srcToken)) throw new KyberError('bad_answer', 'sells a different token');
  if (!same(desc.dstToken, want.dstToken)) throw new KyberError('bad_answer', 'buys a different token');
  if (desc.amount !== want.amountIn) throw new KyberError('bad_answer', 'spends a different amount');
  if (!same(desc.dstReceiver, want.receiver)) throw new KyberError('bad_answer', 'pays someone else');
  if (desc.permit !== '0x') throw new KyberError('bad_answer', 'carries a permit');
  if (desc.flags & (FLAG_PARTIAL_FILL | FLAG_REQUIRES_EXTRA_ETH)) throw new KyberError('bad_answer', 'unsupported swap flags');
  if (kyberFeeBps(desc) > KYBER_MAX_FEE_BPS) throw new KyberError('bad_answer', 'fee above the limit');
  const amountOut = BigInt(build.amountOut);
  if (desc.minReturnAmount <= 0n) throw new KyberError('bad_answer', 'no minimum output');
  // Kyber rounds the minimum itself; allow 5 bps for that, never more.
  if (desc.minReturnAmount * 10_000n < amountOut * BigInt(10_000 - want.slippageBps - 5)) {
    throw new KyberError('bad_answer', 'minimum output is looser than the slippage asked');
  }
  return { minOut: desc.minReturnAmount, amountOut };
}

/** Integrator fee in bps of what it is taken from; absolute fees are converted against the swap's amounts. */
export function kyberFeeBps(desc: {
  feeReceivers: readonly string[];
  feeAmounts: readonly bigint[];
  flags: bigint;
  amount: bigint;
  minReturnAmount: bigint;
}): bigint {
  if (desc.feeReceivers.length === 0 && desc.feeAmounts.length === 0) return 0n;
  if (desc.feeReceivers.length !== desc.feeAmounts.length) return 10_000n;
  const total = desc.feeAmounts.reduce((a, b) => a + b, 0n);
  if (desc.flags & FLAG_FEE_IN_BPS) return total;
  const base = desc.flags & FLAG_FEE_ON_DST ? desc.minReturnAmount : desc.amount;
  return base > 0n ? (total * 10_000n + base - 1n) / base : 10_000n;
}

/** Contract address the approval and swap go to, typed for viem. */
export const kyberRouter = KYBER_ROUTER as Address;
