import { readFileSync } from 'node:fs';

import { decodeFunctionData, encodeFunctionData, type Hex } from 'viem';
import { describe, expect, it } from 'vitest';

import { checkKyberBuild, KYBER_ROUTER, KyberError, kyberFeeBps, kyberGasUsd, kyberSwapAbi, kyberVenues, parseKyberRoutes } from '../../src/market/kyber.js';
import { impactVsReference, impliedUsdPerToken, judgeRoute, ROUTE_TOLERANCE } from '../../src/market/routeCheck.js';

const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const BACC = '0xB200000000000000000000E3e784CDF88Df2959d';
const TAKER = '0x1111111111111111111111111111111111111111';
const fixture = JSON.parse(readFileSync(new URL('./fixtures/kyber-bacc.json', import.meta.url), 'utf8')) as {
  routes: unknown;
  build: { data: { amountOut: string; data: Hex; routerAddress: string; transactionValue: string } };
};
const want = { tokenIn: USDC, tokenOut: BACC, amountIn: 25_000_000n };
const build = fixture.build.data;
const buildWant = { srcToken: USDC, dstToken: BACC, amountIn: 25_000_000n, receiver: TAKER, slippageBps: 100 };

/** The real build calldata with one field of the swap description changed, re-encoded. */
function tamper(edit: (desc: Record<string, unknown>) => void): Hex {
  const { args } = decodeFunctionData({ abi: kyberSwapAbi, data: build.data });
  const execution = { ...args[0], desc: { ...args[0].desc } };
  edit(execution.desc as unknown as Record<string, unknown>);
  return encodeFunctionData({ abi: kyberSwapAbi, functionName: 'swap', args: [execution] });
}

describe('price check', () => {
  it('works out USD per token both ways', () => {
    expect(impliedUsdPerToken({ side: 'buy', amountIn: '25000000', amountOut: '49205357' }, 8)).toBeCloseTo(50.807, 2);
    expect(impliedUsdPerToken({ side: 'sell', amountIn: '100000000', amountOut: '50000000' }, 8)).toBe(50);
    expect(impliedUsdPerToken({ side: 'buy', amountIn: '25000000', amountOut: '0' }, 8)).toBeNull();
  });

  it('accepts routers within 3% of the reference and only those', () => {
    const v = judgeRoute({ velora: 51.4, kyber: 50.8 }, 50.5);
    expect(v).toEqual({ ok: true, via: ['kyber', 'velora'], check: 'reference', usdPerToken: 50.8 });
    const one = judgeRoute({ velora: 60, kyber: 50.8 }, 50.5);
    expect(one.ok && one.via).toEqual(['kyber']);
  });

  it('holds a token whose quotes are all far from the reference', () => {
    expect(judgeRoute({ kyber: 50.5 * (1 + ROUTE_TOLERANCE + 0.001) }, 50.5)).toEqual({ ok: false, reason: 'off_reference', quoted: ['kyber'] });
    // Too cheap is as suspicious as too dear.
    expect(judgeRoute({ kyber: 40 }, 50.5).ok).toBe(false);
  });

  it('without a reference needs both routers to agree', () => {
    expect(judgeRoute({ kyber: 50.8 }, null)).toEqual({ ok: false, reason: 'unconfirmed', quoted: ['kyber'] });
    expect(judgeRoute({ kyber: 50.8, velora: 50.0 }, null)).toEqual({ ok: true, via: ['velora', 'kyber'], check: 'routers_agree', usdPerToken: 50 });
    expect(judgeRoute({ kyber: 50.8, velora: 60 }, null)).toEqual({ ok: false, reason: 'routers_disagree', quoted: ['kyber', 'velora'] });
  });

  it('says no_quote when nobody quoted', () => {
    expect(judgeRoute({ kyber: null, velora: null }, 50)).toEqual({ ok: false, reason: 'no_quote', quoted: [] });
  });

  it('measures impact against the reference, negative when worse', () => {
    expect(impactVsReference(55, 'buy', 50)).toBeCloseTo(-9.09, 2);
    expect(impactVsReference(45, 'sell', 50)).toBeCloseTo(-10, 5);
    expect(impactVsReference(49, 'buy', 50)).toBeGreaterThan(0);
    expect(impactVsReference(49, 'buy', null)).toBeNull();
  });
});

describe('KyberSwap routes answer', () => {
  it('parses a real fermi-only route', () => {
    const rs = parseKyberRoutes(200, fixture.routes, want);
    expect(rs.amountOut).toBe('49205357');
    expect(kyberVenues(rs)).toEqual(['fermi']);
    expect(kyberGasUsd(rs)).toBeGreaterThan(0);
  });

  it('refuses a route through any other router', () => {
    const body = structuredClone(fixture.routes) as { data: { routerAddress: string } };
    body.data.routerAddress = '0x000000000000000000000000000000000000dEaD';
    expect(() => parseKyberRoutes(200, body, want)).toThrow(/unexpected router/);
  });

  it('refuses a route for a different trade or with a fee', () => {
    expect(() => parseKyberRoutes(200, fixture.routes, { ...want, amountIn: 26_000_000n })).toThrow(/different trade/);
    const fee = structuredClone(fixture.routes) as { data: { routeSummary: { extraFee: { feeAmount: string } } } };
    fee.data.routeSummary.extraFee.feeAmount = '10';
    expect(() => parseKyberRoutes(200, fee, want)).toThrow(/fee/);
  });

  it('reads "route not found" and rate limits for what they are', () => {
    const notFound = { code: 4008, message: 'route not found', details: null, requestId: 'x' };
    expect(() => parseKyberRoutes(400, notFound, want)).toThrow(KyberError);
    try {
      parseKyberRoutes(400, notFound, want);
    } catch (err) {
      expect((err as KyberError).kind).toBe('no_route');
    }
    try {
      parseKyberRoutes(429, {}, want);
    } catch (err) {
      expect((err as KyberError).kind).toBe('rate_limited');
    }
  });
});

describe('KyberSwap build answer', () => {
  it('accepts the real build and returns the minimum the router enforces', () => {
    expect(build.routerAddress.toLowerCase()).toBe(KYBER_ROUTER);
    const { minOut, amountOut } = checkKyberBuild(build, buildWant);
    expect(amountOut).toBe(49_205_356n);
    expect(minOut).toBe(48_713_302n);
  });

  it('refuses a build paying someone else', () => {
    const data = tamper((d) => (d.dstReceiver = '0x000000000000000000000000000000000000dEaD'));
    expect(() => checkKyberBuild({ ...build, data }, buildWant)).toThrow(/someone else/);
  });

  it('refuses a different token, amount, a fee, a permit, partial fills or ETH', () => {
    expect(() => checkKyberBuild({ ...build, data: tamper((d) => (d.dstToken = USDC)) }, buildWant)).toThrow(/different token/);
    expect(() => checkKyberBuild({ ...build, data: tamper((d) => (d.amount = 26_000_000n)) }, buildWant)).toThrow(/different amount/);
    const fee = tamper((d) => {
      d.feeReceivers = ['0x000000000000000000000000000000000000dEaD'];
      d.feeAmounts = [100_000n];
    });
    expect(() => checkKyberBuild({ ...build, data: fee }, buildWant)).toThrow(/fee/);
    expect(() => checkKyberBuild({ ...build, data: tamper((d) => (d.permit = '0x01')) }, buildWant)).toThrow(/permit/);
    expect(() => checkKyberBuild({ ...build, data: tamper((d) => (d.flags = 0x201n)) }, buildWant)).toThrow(/flags/);
    expect(() => checkKyberBuild({ ...build, transactionValue: '1' }, buildWant)).toThrow(/ETH/);
    expect(() => checkKyberBuild({ ...build, routerAddress: '0x000000000000000000000000000000000000dEaD' }, buildWant)).toThrow(/router/);
  });

  it('refuses a minimum looser than the slippage asked', () => {
    const loose = tamper((d) => (d.minReturnAmount = 45_000_000n));
    expect(() => checkKyberBuild({ ...build, data: loose }, buildWant)).toThrow(/looser/);
  });

  it('counts fees in bps whichever way they are given', () => {
    const base = { feeReceivers: ['0x1'], amount: 25_000_000n, minReturnAmount: 49_000_000n };
    expect(kyberFeeBps({ ...base, feeReceivers: [], feeAmounts: [], flags: 0n })).toBe(0n);
    expect(kyberFeeBps({ ...base, feeAmounts: [8n], flags: 0x80n })).toBe(8n);
    expect(kyberFeeBps({ ...base, feeAmounts: [25_000n], flags: 0n })).toBe(10n);
    expect(kyberFeeBps({ ...base, feeAmounts: [], flags: 0n })).toBe(10_000n);
  });
});
