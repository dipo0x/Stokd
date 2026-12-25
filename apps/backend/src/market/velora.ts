/**
 * Velora (ParaSwap) Augustus V6.2 calldata, checked before it reaches a wallet or a Stokd contract. Pure, so it
 * can be tested against real captured answers (test/unit/fixtures/velora-base.json). The calls live in swap.ts.
 *
 * The router address alone says nothing about what the call does: the calldata names the tokens, the amount,
 * who gets the output and the minimum. A wrong or tampered answer from Velora's API could pay someone else or
 * accept nothing, so it is decoded and refused on any difference. Only the swap functions Velora has actually
 * answered with on Base are known; anything else is refused (a personal trade then falls back to KyberSwap).
 * The apps make the same check before signing (apps/mobile/src/lib/swapGuard.ts).
 */
import { decodeFunctionData, parseAbi, type Hex } from 'viem';

/** Augustus V6.2 on Base: the only contract a Velora swap may approve or call. */
export const VELORA_ROUTER = '0x6a000f20005980200259b80c5102003040001068';

const ZERO = '0x0000000000000000000000000000000000000000';
/** Velora's default partner fee is 1 bp; anything above 0.10% is refused (the apps use the same cap). */
const MAX_FEE_BPS = 10n;

/**
 * The swap functions Velora answers with on Base, from Augustus V6.2. Each selector was checked against live
 * calldata: 0xe3ead59e swapExactAmountIn (stock routes), 0x876a02f6 swapExactAmountInOnUniswapV3.
 */
export const veloraSwapAbi = parseAbi([
  'function swapExactAmountIn(address executor, (address srcToken, address destToken, uint256 fromAmount, uint256 toAmount, uint256 quotedAmount, bytes32 metadata, address beneficiary) swapData, uint256 partnerAndFee, bytes permit, bytes executorData)',
  'function swapExactAmountInOnUniswapV3((address srcToken, address destToken, uint256 fromAmount, uint256 toAmount, uint256 quotedAmount, bytes32 metadata, address beneficiary, bytes pools) uniData, uint256 partnerAndFee, bytes permit)',
]);

export class VeloraCheckError extends Error {}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * Throws unless `data` swaps exactly `amountIn` of `srcToken` for `dstToken`, pays `receiver` (or whoever calls
 * the router, which is `receiver` itself), and accepts no less than `minOut`. Returns the minimum it enforces.
 */
export function checkVeloraBuild(data: Hex, want: { srcToken: string; dstToken: string; amountIn: bigint; receiver: string; minOut: bigint }): { minOut: bigint } {
  let call;
  try {
    call = decodeFunctionData({ abi: veloraSwapAbi, data });
  } catch {
    throw new VeloraCheckError('not a swap function this server knows');
  }
  const [swap, partnerAndFee, permit] = call.functionName === 'swapExactAmountIn' ? [call.args[1], call.args[2], call.args[3]] : [call.args[0], call.args[1], call.args[2]];
  if (!same(swap.srcToken, want.srcToken)) throw new VeloraCheckError('swap sells a different token');
  if (!same(swap.destToken, want.dstToken)) throw new VeloraCheckError('swap buys a different token');
  if (swap.fromAmount !== want.amountIn) throw new VeloraCheckError('swap spends a different amount');
  // The zero address means "whoever called the router": the wallet itself, or the contract swapping for people.
  if (!same(swap.beneficiary, ZERO) && !same(swap.beneficiary, want.receiver)) throw new VeloraCheckError('swap pays someone else');
  if (swap.toAmount <= 0n || swap.toAmount < want.minOut) throw new VeloraCheckError('swap accepts less than the quoted minimum');
  if ((partnerAndFee & 0x3fffn) > MAX_FEE_BPS) throw new VeloraCheckError('swap carries a fee above the limit');
  if (permit !== '0x') throw new VeloraCheckError('swap carries an unexpected permit');
  return { minOut: swap.toAmount };
}
