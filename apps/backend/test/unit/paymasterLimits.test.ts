/**
 * The paymaster proxy's sponsorship caps (routes/paymaster.ts): each account gets a limited number of real
 * sponsorships (pm_getPaymasterData) an hour, whatever IP it comes from, while estimates (stub data) are free.
 * The upstream paymaster is stubbed.
 */
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance } from 'fastify';
import { encodeFunctionData, type Hex } from 'viem';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const SQUAD = '0x' + '5c'.repeat(20);
process.env.SQUAD_ADDRESS = SQUAD;
process.env.SQUAD_CHAIN_ID = '8453';
process.env.CDP_PAYMASTER_URL = 'https://paymaster.invalid/rpc';

const { paymasterRoutes, SPONSORED_PER_SENDER_HOUR } = await import('../../src/routes/paymaster.js');
const { smartAccountAbi, squadAbi } = await import('../../src/chain/abi.js');

let app: FastifyInstance;
let forwarded = 0;

beforeAll(async () => {
  vi.stubGlobal('fetch', async () => {
    forwarded++;
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { paymasterAndData: '0x' } }), { status: 200 });
  });
  app = Fastify();
  await app.register(rateLimit, { global: false });
  await app.register(paymasterRoutes);
  await app.ready();
});

afterAll(async () => {
  vi.unstubAllGlobals();
  await app?.close();
});

// A refund-style call (claimOwed) is sponsored for everyone, so no eligibility check is involved.
const callData = encodeFunctionData({
  abi: smartAccountAbi,
  functionName: 'execute',
  args: [SQUAD as Hex, 0n, encodeFunctionData({ abi: squadAbi, functionName: 'claimOwed', args: ['0x' + '11'.repeat(20) as Hex] })],
});
let ip = 0;
const ask = (method: string, sender: string) =>
  app.inject({
    method: 'POST',
    url: '/v1/paymaster',
    // A new IP every time: the per-IP cap must not be what stops this.
    remoteAddress: `10.0.${Math.floor(++ip / 250)}.${ip % 250}`,
    payload: { jsonrpc: '2.0', id: 1, method, params: [{ sender, callData }, '0x' + '00'.repeat(20), '0x2105'] },
  });

describe('paymaster sponsorship caps', () => {
  it('stops sponsoring one account past its hourly cap, even from fresh IPs', async () => {
    const sender = '0x' + 'a1'.repeat(20);
    for (let i = 0; i < SPONSORED_PER_SENDER_HOUR; i++) expect((await ask('pm_getPaymasterData', sender)).json()).toHaveProperty('result');
    const over = (await ask('pm_getPaymasterData', sender.toUpperCase().replace('0X', '0x'))).json();
    expect(over.error.message).toMatch(/too many sponsored operations/);
    expect(forwarded).toBe(SPONSORED_PER_SENDER_HOUR);
  });

  it('still answers estimates for that account, and sponsors other accounts', async () => {
    expect((await ask('pm_getPaymasterStubData', '0x' + 'a1'.repeat(20))).json()).toHaveProperty('result');
    expect((await ask('pm_getPaymasterData', '0x' + 'b2'.repeat(20))).json()).toHaveProperty('result');
  });

  it('refuses a sender that is not an address', async () => {
    expect((await ask('pm_getPaymasterData', 'not-an-address')).json().error.code).toBe(-32602);
  });
});
