import { createHmac } from 'node:crypto';

import { keccak256, toBytes } from 'viem';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const WALLET = '0x00000000000000000000000000000000000000aa';
const OTHER = '0x00000000000000000000000000000000000000bb';
const USDC = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';

async function load(vars: Record<string, string> = {}) {
  vi.resetModules();
  for (const [k, v] of Object.entries(vars)) vi.stubEnv(k, v);
  return { alchemy: await import('../../src/providers/alchemy.js'), moralis: await import('../../src/providers/moralis.js') };
}

describe('webhook signatures', () => {
  beforeEach(() => vi.stubEnv('NODE_ENV', 'test'));
  afterEach(() => vi.unstubAllEnvs());

  it('accepts only an Alchemy HMAC made with the signing key over the exact body', async () => {
    const { alchemy } = await load();
    const body = '{"type":"ADDRESS_ACTIVITY"}';
    const sig = createHmac('sha256', 'signing-key').update(body).digest('hex');
    expect(alchemy.alchemySignatureOk(body, sig, 'signing-key')).toBe(true);
    expect(alchemy.alchemySignatureOk(`${body} `, sig, 'signing-key')).toBe(false);
    expect(alchemy.alchemySignatureOk(body, sig, 'other-key')).toBe(false);
    expect(alchemy.alchemySignatureOk(body, 'zz', 'signing-key')).toBe(false);
    expect(alchemy.alchemySignatureOk(body, undefined, 'signing-key')).toBe(false);
    // No key configured: nothing is trusted.
    expect(alchemy.alchemySignatureOk(body, sig, undefined)).toBe(false);
  });

  it('accepts only a Moralis keccak(body + secret)', async () => {
    const { moralis } = await load();
    const body = '{"confirmed":false}';
    const sig = keccak256(toBytes(body + 'secret'));
    expect(moralis.moralisSignatureOk(body, sig, 'secret')).toBe(true);
    expect(moralis.moralisSignatureOk(body, sig.toUpperCase().replace('0X', '0x'), 'secret')).toBe(true);
    expect(moralis.moralisSignatureOk(body, sig, 'wrong')).toBe(false);
    expect(moralis.moralisSignatureOk(body, sig, undefined)).toBe(false);
  });
});

describe('webhook payloads', () => {
  beforeEach(() => vi.stubEnv('NODE_ENV', 'test'));
  afterEach(() => vi.unstubAllEnvs());

  it('reads ERC-20 moves from Alchemy Address Activity on Base, skipping ETH and removed logs', async () => {
    const { alchemy } = await load();
    const out = alchemy.alchemyTransfers({
      type: 'ADDRESS_ACTIVITY',
      event: {
        network: 'BASE_MAINNET',
        activity: [
          { fromAddress: OTHER, toAddress: WALLET.toUpperCase().replace('0X', '0x'), hash: '0xABC', category: 'token', rawContract: { rawValue: '0x4c4b40', address: USDC, decimals: 6 }, log: { logIndex: '0x3' } },
          { fromAddress: OTHER, toAddress: WALLET, hash: '0xdef', category: 'external', rawContract: { rawValue: '0x1', address: null } },
          { fromAddress: OTHER, toAddress: WALLET, hash: '0x123', category: 'token', rawContract: { rawValue: '0x1', address: USDC, decimals: 6 }, log: { logIndex: '0x1', removed: true } },
        ],
      },
    });
    expect(out).toEqual([{ token: USDC, from: OTHER, to: WALLET, raw: 5_000_000n, decimals: 6, hash: '0xabc', logIndex: 3 }]);
    expect(alchemy.alchemyTransfers({ type: 'ADDRESS_ACTIVITY', event: { network: 'ETH_MAINNET', activity: [] } })).toEqual([]);
    expect(alchemy.alchemyTransfers(null)).toEqual([]);
  });

  it('reads ERC-20 moves from a Moralis stream on Base, and nothing from the empty test delivery', async () => {
    const { moralis } = await load();
    expect(
      moralis.moralisTransfers({
        chainId: '0x2105',
        confirmed: false,
        erc20Transfers: [{ transactionHash: '0xAAA', logIndex: '7', contract: USDC, from: OTHER, to: WALLET, value: '2500000', tokenDecimals: '6' }],
      }),
    ).toEqual([{ token: USDC, from: OTHER, to: WALLET, raw: 2_500_000n, decimals: 6, hash: '0xaaa', logIndex: 7 }]);
    expect(moralis.moralisTransfers({ chainId: '', erc20Transfers: [] })).toEqual([]);
    expect(moralis.moralisTransfers({ chainId: '0x1', erc20Transfers: [{ transactionHash: '0x1', contract: USDC, from: OTHER, to: WALLET, value: '1' }] })).toEqual([]);
  });
});

describe('Alchemy RPC', () => {
  beforeEach(() => vi.stubEnv('NODE_ENV', 'test'));
  afterEach(() => vi.unstubAllEnvs());

  it('has no URL without a key, and Solana keeps the public RPC then', async () => {
    const { alchemy } = await load({ ALCHEMY_API_KEY: '' });
    expect(alchemy.alchemyRpcUrl(8453)).toBeNull();
    expect(await alchemy.solanaRpc()).toBe('https://api.mainnet-beta.solana.com');
  });

  it('uses Alchemy for Base URLs, and for Solana only once it answers', async () => {
    let { alchemy } = await load({ ALCHEMY_API_KEY: 'k' });
    expect(alchemy.alchemyRpcUrl(8453)).toBe('https://base-mainnet.g.alchemy.com/v2/k');
    expect(alchemy.alchemyRpcUrl(84532)).toBe('https://base-sepolia.g.alchemy.com/v2/k');
    // Solana not switched on for the Alchemy app: the public RPC is used.
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { code: -32600, message: 'SOLANA_MAINNET is not enabled' } }), { status: 200 })));
    expect(await alchemy.solanaRpc()).toBe('https://api.mainnet-beta.solana.com');
    ({ alchemy } = await load({ ALCHEMY_API_KEY: 'k' }));
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ result: 123 }), { status: 200 })));
    expect(await alchemy.solanaRpc()).toBe('https://solana-mainnet.g.alchemy.com/v2/k');
    // A Solana RPC chosen on purpose always wins.
    ({ alchemy } = await load({ ALCHEMY_API_KEY: 'k', SOLANA_RPC_URL: 'https://my.solana.rpc' }));
    expect(await alchemy.solanaRpc()).toBe('https://my.solana.rpc');
    vi.unstubAllGlobals();
  });
});
