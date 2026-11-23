import { decodeFunctionData, encodeFunctionData, erc20Abi, parseAbi, type Hex } from 'viem';

import { assertSafeSwapCalls, UnsafeSwapError, type GuardedCall, type GuardedQuote } from '../swapGuard';
import kyberVector from './fixtures/kyber-bacc-build.json';

const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const ROUTER = '0x6A000F20005980200259B80c5102003040001068';
const STOCK = '0x2222222222222222222222222222222222222222';
const TAKER = '0x1111111111111111111111111111111111111111';
const ATTACKER = '0x9999999999999999999999999999999999999999';
const ZERO = '0x0000000000000000000000000000000000000000';
const ZERO32 = `0x${'0'.repeat(64)}` as Hex;

const swapAbi = parseAbi([
  'function swapExactAmountIn(address executor, (address srcToken, address destToken, uint256 fromAmount, uint256 toAmount, uint256 quotedAmount, bytes32 metadata, address beneficiary) swapData, uint256 partnerAndFee, bytes permit, bytes executorData)',
]);

type Build = {
  side?: 'buy' | 'sell';
  amountIn?: bigint;
  out?: bigint;
  minOut?: bigint;
  slippageBps?: number;
  spender?: string;
  approveAmount?: bigint;
  approveOn?: string;
  swapTo?: string;
  beneficiary?: string;
  toAmount?: bigint;
  fee?: bigint;
  permit?: Hex;
  value?: string;
  src?: string;
  dest?: string;
  fromAmount?: bigint;
};

function build(o: Build = {}) {
  const side = o.side ?? 'buy';
  const amountIn = o.amountIn ?? 10_000_000n;
  const out = o.out ?? 50_000_000_000_000_000n;
  const slippageBps = o.slippageBps ?? 100;
  const minOut = o.minOut ?? (out * BigInt(10_000 - slippageBps)) / 10_000n;
  const sell = side === 'buy' ? USDC : STOCK;
  const buy = side === 'buy' ? STOCK : USDC;
  const approve: GuardedCall = {
    to: o.approveOn ?? sell,
    data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [(o.spender ?? ROUTER) as Hex, o.approveAmount ?? amountIn] }),
    value: '0',
  };
  const swap: GuardedCall = {
    to: o.swapTo ?? ROUTER,
    data: encodeFunctionData({
      abi: swapAbi,
      functionName: 'swapExactAmountIn',
      args: [
        ZERO,
        {
          srcToken: (o.src ?? sell) as Hex,
          destToken: (o.dest ?? buy) as Hex,
          fromAmount: o.fromAmount ?? amountIn,
          toAmount: o.toAmount ?? minOut,
          quotedAmount: out,
          metadata: ZERO32,
          beneficiary: (o.beneficiary ?? TAKER) as Hex,
        },
        o.fee ?? 1n,
        o.permit ?? '0x',
        '0x',
      ],
    }),
    value: o.value ?? '0',
  };
  const quote: GuardedQuote = { side, amountIn: amountIn.toString(), amountOut: out.toString(), minOut: minOut.toString(), slippageBps };
  return { calls: [approve, swap], quote, side, stock: STOCK, amountIn: amountIn.toString(), taker: TAKER as string | null };
}

const blocked = (input: ReturnType<typeof build>) => {
  try {
    assertSafeSwapCalls(input);
  } catch (err) {
    expect(err).toBeInstanceOf(UnsafeSwapError);
    return (err as UnsafeSwapError).reason;
  }
  throw new Error('expected the swap to be blocked');
};

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe('assertSafeSwapCalls', () => {
  it('accepts an honest buy and an honest sell', () => {
    expect(() => assertSafeSwapCalls(build())).not.toThrow();
    expect(() => assertSafeSwapCalls(build({ side: 'sell', amountIn: 3n * 10n ** 17n, out: 9_000_000n }))).not.toThrow();
  });

  it('accepts the zero address as beneficiary (the sender is the wallet)', () => {
    expect(() => assertSafeSwapCalls(build({ beneficiary: ZERO }))).not.toThrow();
  });

  it('is not fooled by address case', () => {
    const input = build();
    expect(() => assertSafeSwapCalls({ ...input, stock: STOCK.toUpperCase().replace('0X', '0x'), taker: TAKER.toUpperCase().replace('0X', '0x') })).not.toThrow();
  });

  it('refuses without a wallet address', () => {
    expect(blocked({ ...build(), taker: null })).toMatch(/wallet address/);
  });

  it('refuses anything but exactly two calls', () => {
    const input = build();
    expect(blocked({ ...input, calls: [input.calls[0]!] })).toMatch(/expected 2 calls/);
    expect(blocked({ ...input, calls: [...input.calls, input.calls[1]!] })).toMatch(/expected 2 calls/);
  });

  it('refuses tokens delivered to someone else', () => {
    expect(blocked(build({ beneficiary: ATTACKER }))).toMatch(/pays someone else/);
  });

  it('refuses an approval for an unknown spender, a different amount or the wrong token', () => {
    expect(blocked(build({ spender: ATTACKER }))).toMatch(/unknown address/);
    expect(blocked(build({ approveAmount: 10n ** 30n }))).toMatch(/different amount/);
    expect(blocked(build({ approveOn: STOCK }))).toMatch(/wrong token/);
  });

  it('refuses a swap sent anywhere but the router', () => {
    expect(blocked(build({ swapTo: ATTACKER }))).toMatch(/unknown contract/);
  });

  it('refuses ETH riding along', () => {
    expect(blocked(build({ value: '1' }))).toMatch(/sends ETH/);
  });

  it('refuses a swap of other tokens or amounts than asked', () => {
    expect(blocked(build({ src: ATTACKER }))).toMatch(/sells a different token/);
    expect(blocked(build({ dest: ATTACKER }))).toMatch(/buys a different token/);
    expect(blocked(build({ fromAmount: 11_000_000n }))).toMatch(/spends a different amount/);
  });

  it('refuses a minimum below what was shown, or slippage above the cap', () => {
    expect(blocked(build({ toAmount: 1n }))).toMatch(/less than the minimum/);
    expect(blocked(build({ slippageBps: 301 }))).toMatch(/slippage is above the limit/);
    expect(blocked(build({ minOut: 1n }))).toMatch(/looser than the slippage/);
  });

  it('refuses a fee above the cap, or a permit', () => {
    expect(() => assertSafeSwapCalls(build({ fee: 10n }))).not.toThrow();
    expect(blocked(build({ fee: 11n }))).toMatch(/fee above the limit/);
    expect(blocked(build({ permit: '0x1234' }))).toMatch(/unexpected permit/);
  });

  it('refuses a quote for the other side or another amount', () => {
    const input = build();
    expect(blocked({ ...input, quote: { ...input.quote, side: 'sell' } })).toMatch(/other direction/);
    expect(blocked({ ...input, amountIn: '9999999' })).toMatch(/quote amount differs/);
  });

  it('refuses calls that are not what they claim', () => {
    const input = build();
    const [approve, swap] = input.calls as [GuardedCall, GuardedCall];
    expect(blocked({ ...input, calls: [{ ...approve, data: '0xdeadbeef' }, swap] })).toMatch(/not an approval/);
    expect(blocked({ ...input, calls: [approve, { ...swap, data: '0xdeadbeef' }] })).toMatch(/not a swap/);
  });
});

// ---------------------------------------------------------------- KyberSwap, against a real build


const KYBER = '0x6131B5fae19EA4f9D964eAc0408E4408b66337b5';
const kyberAbi = parseAbi([
  'struct SwapDescriptionV2 { address srcToken; address dstToken; address[] srcReceivers; uint256[] srcAmounts; address[] feeReceivers; uint256[] feeAmounts; address dstReceiver; uint256 amount; uint256 minReturnAmount; uint256 flags; bytes permit; }',
  'struct SwapExecutionParams { address callTarget; address approveTarget; bytes targetData; SwapDescriptionV2 desc; bytes clientData; }',
  'function swap(SwapExecutionParams execution) payable returns (uint256 returnAmount, uint256 gasUsed)',
]);

/** The captured Kyber build, with one field of its swap description changed and re-encoded. */
function kyberData(edit?: (desc: Record<string, unknown>) => void): string {
  if (!edit) return kyberVector.data;
  const { args } = decodeFunctionData({ abi: kyberAbi, data: kyberVector.data as Hex });
  const execution = { ...args[0], desc: { ...args[0].desc } };
  edit(execution.desc as unknown as Record<string, unknown>);
  return encodeFunctionData({ abi: kyberAbi, functionName: 'swap', args: [execution] });
}

function kyber(o: { data?: string; spender?: string; swapTo?: string; minOut?: string; router?: 'velora' | 'kyber'; value?: string } = {}) {
  const amountIn = BigInt(kyberVector.amountIn);
  const approve: GuardedCall = {
    to: USDC,
    data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [(o.spender ?? KYBER) as Hex, amountIn] }),
    value: '0',
  };
  const swap: GuardedCall = { to: o.swapTo ?? kyberVector.routerAddress, data: o.data ?? kyberData(), value: o.value ?? kyberVector.transactionValue };
  const quote: GuardedQuote = {
    side: 'buy',
    amountIn: kyberVector.amountIn,
    amountOut: kyberVector.amountOut,
    minOut: o.minOut ?? kyberVector.minOut,
    slippageBps: kyberVector.slippageBps,
    router: o.router ?? 'kyber',
  };
  return { calls: [approve, swap], quote, side: 'buy' as const, stock: kyberVector.stock, amountIn: kyberVector.amountIn, taker: kyberVector.taker as string | null };
}

describe('assertSafeSwapCalls with KyberSwap', () => {
  it('accepts a real Kyber build (25 USDC -> BACc through fermi)', () => {
    expect(() => assertSafeSwapCalls(kyber())).not.toThrow();
  });

  it('refuses when the approval or the swap target is not the pinned Kyber router', () => {
    expect(blocked(kyber({ spender: ROUTER }))).toMatch(/unknown address/);
    expect(blocked(kyber({ spender: ATTACKER }))).toMatch(/unknown address/);
    expect(blocked(kyber({ swapTo: ATTACKER }))).toMatch(/unknown contract/);
  });

  it('refuses Kyber calldata sent to the Velora router, and a mislabelled router', () => {
    expect(blocked(kyber({ swapTo: ROUTER, spender: ROUTER, router: 'velora' }))).toMatch(/not a swap this app knows/);
    expect(blocked(kyber({ router: 'velora' }))).toMatch(/different router/);
  });

  it('refuses tokens delivered to someone else, even the zero address', () => {
    expect(blocked(kyber({ data: kyberData((d) => (d.dstReceiver = ATTACKER)) }))).toMatch(/pays someone else/);
    expect(blocked(kyber({ data: kyberData((d) => (d.dstReceiver = ZERO)) }))).toMatch(/pays someone else/);
  });

  it('refuses other tokens or amounts', () => {
    expect(blocked(kyber({ data: kyberData((d) => (d.srcToken = ATTACKER)) }))).toMatch(/sells a different token/);
    expect(blocked(kyber({ data: kyberData((d) => (d.dstToken = ATTACKER)) }))).toMatch(/buys a different token/);
    expect(blocked(kyber({ data: kyberData((d) => (d.amount = 26_000_000n)) }))).toMatch(/spends a different amount/);
    expect(blocked(kyber({ data: kyberData((d) => (d.srcAmounts = [26_000_000n])) }))).toMatch(/spends a different amount/);
  });

  it('refuses a minimum below the quote', () => {
    expect(blocked(kyber({ data: kyberData((d) => (d.minReturnAmount = 48_000_000n)) }))).toMatch(/less than the minimum/);
  });

  it('refuses partial fills, extra ETH, a permit and ETH riding along', () => {
    expect(blocked(kyber({ data: kyberData((d) => (d.flags = 0x201n)) }))).toMatch(/option this app does not allow/);
    expect(blocked(kyber({ data: kyberData((d) => (d.flags = 0x202n)) }))).toMatch(/option this app does not allow/);
    expect(blocked(kyber({ data: kyberData((d) => (d.permit = '0x1234')) }))).toMatch(/unexpected permit/);
    expect(blocked(kyber({ value: '1' }))).toMatch(/sends ETH/);
  });

  it('allows a fee up to the cap and refuses one above it', () => {
    const fee = (amounts: bigint[], flags: bigint) =>
      kyberData((d) => {
        d.feeReceivers = amounts.map(() => ATTACKER);
        d.feeAmounts = amounts;
        d.flags = flags;
      });
    expect(() => assertSafeSwapCalls(kyber({ data: fee([10n], 0x280n) }))).not.toThrow();
    expect(blocked(kyber({ data: fee([11n], 0x280n) }))).toMatch(/fee above the limit/);
    expect(blocked(kyber({ data: fee([100_000n], 0x200n) }))).toMatch(/fee above the limit/);
  });
});
