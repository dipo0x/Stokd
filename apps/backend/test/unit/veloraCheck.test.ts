/**
 * Velora calldata checks (market/velora.ts) against real answers from Velora's API on Base
 * (fixtures/velora-base.json), and against each way a tampered answer could differ.
 */
import { readFileSync } from 'node:fs';

import { decodeFunctionData, encodeFunctionData, type Hex } from 'viem';
import { describe, expect, it } from 'vitest';

import { checkVeloraBuild, VELORA_ROUTER, veloraSwapAbi } from '../../src/market/velora.js';

type Captured = { srcToken: string; destToken: string; srcAmount: string; destAmount: string; destAmountAfterFee: string; to: string; data: Hex; slippageBps: number };
const fixture = JSON.parse(readFileSync(new URL('./fixtures/velora-base.json', import.meta.url), 'utf8')) as { user: string; buy: Captured; sell: Captured; uniswapV3: Captured };

/** What swap.ts asks of a build: the quoted tokens and amount, the user, and the quote's floor less 1 bp. */
const want = (c: Captured, over: Partial<Parameters<typeof checkVeloraBuild>[1]> = {}) => ({
  srcToken: c.srcToken,
  dstToken: c.destToken,
  amountIn: BigInt(c.srcAmount),
  receiver: fixture.user,
  minOut: (BigInt(c.destAmountAfterFee) * BigInt(10_000 - c.slippageBps - 1)) / 10_000n,
  ...over,
});

/** The buy calldata with one field of its swap struct changed. */
function tampered(change: Record<string, unknown>, args: { fee?: bigint; permit?: Hex } = {}): Hex {
  const call = decodeFunctionData({ abi: veloraSwapAbi, data: fixture.buy.data });
  if (call.functionName !== 'swapExactAmountIn') throw new Error('fixture changed');
  const [executor, swap, fee, permit, executorData] = call.args;
  return encodeFunctionData({ abi: veloraSwapAbi, functionName: 'swapExactAmountIn', args: [executor, { ...swap, ...change }, args.fee ?? fee, args.permit ?? permit, executorData] });
}

describe('Velora calldata, as Velora really sends it', () => {
  it('passes the captured buy, sell and Uniswap V3 answers, and returns the minimum they enforce', () => {
    expect(fixture.buy.to).toBe(VELORA_ROUTER);
    expect(checkVeloraBuild(fixture.buy.data, want(fixture.buy))).toEqual({ minOut: 17_573_472n });
    expect(checkVeloraBuild(fixture.sell.data, want(fixture.sell)).minOut).toBe(139_401_416n);
    expect(checkVeloraBuild(fixture.uniswapV3.data, want(fixture.uniswapV3)).minOut).toBe(15_656_536_566_503_495n);
  });
});

describe('Velora calldata, tampered', () => {
  const someoneElse = '0x' + '66'.repeat(20);
  it('refuses a swap that pays someone else', () => {
    expect(() => checkVeloraBuild(tampered({ beneficiary: someoneElse }), want(fixture.buy))).toThrow(/pays someone else/);
    // Naming the user explicitly is the same as the zero address.
    expect(() => checkVeloraBuild(tampered({ beneficiary: fixture.user.toLowerCase() }), want(fixture.buy))).not.toThrow();
  });
  it('refuses another token, another amount, or a looser minimum', () => {
    expect(() => checkVeloraBuild(tampered({ destToken: someoneElse }), want(fixture.buy))).toThrow(/different token/);
    expect(() => checkVeloraBuild(tampered({ srcToken: someoneElse }), want(fixture.buy))).toThrow(/different token/);
    expect(() => checkVeloraBuild(tampered({ fromAmount: 25_000_001n }), want(fixture.buy))).toThrow(/different amount/);
    expect(() => checkVeloraBuild(tampered({ toAmount: 1n }), want(fixture.buy))).toThrow(/less than the quoted minimum/);
    expect(() => checkVeloraBuild(tampered({ toAmount: 0n }), want(fixture.buy, { minOut: 0n }))).toThrow(/less than the quoted minimum/);
  });
  it('refuses a fee above the cap and a permit', () => {
    expect(() => checkVeloraBuild(tampered({}, { fee: 50n }), want(fixture.buy))).toThrow(/fee/);
    expect(() => checkVeloraBuild(tampered({}, { permit: '0x01' }), want(fixture.buy))).toThrow(/permit/);
  });
  it('refuses any function it does not know', () => {
    expect(() => checkVeloraBuild(('0xdeadbeef' + fixture.buy.data.slice(10)) as Hex, want(fixture.buy))).toThrow(/not a swap function/);
    expect(() => checkVeloraBuild('0x', want(fixture.buy))).toThrow(/not a swap function/);
  });
});
