import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const WALLET = '0x00000000000000000000000000000000000000aa';
const OTHER = '0x00000000000000000000000000000000000000bb';
const USDC = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';

const blockscoutBody = {
  items: [
    { token: { address_hash: USDC }, from: { hash: OTHER }, to: { hash: WALLET }, total: { value: '5000000', decimals: '6' }, transaction_hash: '0xaaa', log_index: 3, timestamp: '2026-11-20T10:00:00Z' },
  ],
};
const alchemyBody = (side: 'out' | 'in') => ({
  result: {
    transfers: [
      side === 'in'
        ? { hash: '0xbbb', uniqueId: '0xbbb:log:7', from: OTHER, to: WALLET, rawContract: { value: '0x2dc6c0', address: USDC, decimal: '0x6' }, metadata: { blockTimestamp: '2026-11-21T10:00:00.000Z' } }
        : { hash: '0xccc', uniqueId: '0xccc:log:2', from: WALLET, to: OTHER, rawContract: { value: '0x0f4240', address: USDC, decimal: '0x6' }, metadata: { blockTimestamp: '2026-11-22T10:00:00.000Z' } },
    ],
  },
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const blocked = () => new Response('<html>Just a moment...</html>', { status: 403 });

const moralisBody = {
  result: [
    { address: USDC.toUpperCase().replace('0X', '0x'), from_address: OTHER, to_address: WALLET, value: '7000000', token_decimals: '6', transaction_hash: '0xddd', log_index: 5, block_timestamp: '2026-11-23T10:00:00.000Z' },
    { address: USDC, from_address: WALLET, to_address: OTHER, value: '1000000', token_decimals: '6', transaction_hash: '0xeee', log_index: 1, block_timestamp: '2026-11-22T10:00:00.000Z' },
  ],
};

async function load(alchemyKey?: string, moralisKey?: string) {
  vi.resetModules();
  vi.stubEnv('ALCHEMY_API_KEY', alchemyKey ?? '');
  vi.stubEnv('MORALIS_API_KEY', moralisKey ?? '');
  return import('../../src/market/transfers.js');
}

describe('transfer providers', () => {
  beforeEach(() => {
    vi.stubEnv('NODE_ENV', 'test');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('uses Blockscout while it answers, and never touches Alchemy', async () => {
    const fetchMock = vi.fn(async (_url: string) => json(blockscoutBody));
    vi.stubGlobal('fetch', fetchMock);
    const { erc20Transfers } = await load('key');
    const out = await erc20Transfers('mainnet', WALLET);
    expect(out).toHaveLength(1);
    expect(out![0]).toMatchObject({ token: USDC, from: OTHER, to: WALLET, raw: 5_000_000n, decimals: 6, hash: '0xaaa', logIndex: 3 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]![0])).toContain('base.blockscout.com');
  });

  it('switches to Alchemy when Blockscout is blocked (403), reading both directions', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes('blockscout')) return blocked();
      const params = JSON.parse(String(init?.body)).params[0];
      return json(alchemyBody(params.fromAddress ? 'out' : 'in'));
    });
    vi.stubGlobal('fetch', fetchMock);
    const { erc20Transfers } = await load('secret');
    const out = await erc20Transfers('mainnet', WALLET);
    expect(out!.map((t) => t.hash)).toEqual(['0xccc', '0xbbb']); // newest first
    expect(out![1]).toMatchObject({ raw: 3_000_000n, decimals: 6, logIndex: 7, to: WALLET });
    const alchemyCalls = fetchMock.mock.calls.filter(([u]) => String(u).includes('alchemy'));
    expect(alchemyCalls).toHaveLength(2);
    expect(String(alchemyCalls[0]![0])).toBe('https://base-mainnet.g.alchemy.com/v2/secret');
  });

  it('opens the breaker after repeated failures, so a blocked Blockscout is skipped without waiting', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes('blockscout')) return blocked();
      const params = JSON.parse(String(init?.body)).params[0];
      return json(alchemyBody(params.fromAddress ? 'out' : 'in'));
    });
    vi.stubGlobal('fetch', fetchMock);
    const { erc20Transfers } = await load('secret');
    await erc20Transfers('mainnet', WALLET);
    await erc20Transfers('mainnet', WALLET); // second failure opens it
    const before = fetchMock.mock.calls.filter(([u]) => String(u).includes('blockscout')).length;
    await erc20Transfers('mainnet', WALLET);
    await erc20Transfers('mainnet', WALLET);
    const after = fetchMock.mock.calls.filter(([u]) => String(u).includes('blockscout')).length;
    expect(before).toBe(2);
    expect(after).toBe(2); // not asked again while open
  });

  it('tries Blockscout again once the pause is over, and goes back to it when it works', async () => {
    vi.useFakeTimers();
    let blockscoutUp = false;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes('blockscout')) return blockscoutUp ? json(blockscoutBody) : blocked();
      const params = JSON.parse(String(init?.body)).params[0];
      return json(alchemyBody(params.fromAddress ? 'out' : 'in'));
    });
    vi.stubGlobal('fetch', fetchMock);
    const { erc20Transfers } = await load('secret');
    await erc20Transfers('mainnet', WALLET);
    await erc20Transfers('mainnet', WALLET);
    blockscoutUp = true;
    vi.advanceTimersByTime(61_000);
    const out = await erc20Transfers('mainnet', WALLET);
    expect(out!.map((t) => t.hash)).toEqual(['0xaaa']);
    vi.useRealTimers();
  });

  it('answers null when Blockscout fails and no backup key is set', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => blocked()));
    const { erc20Transfers } = await load();
    expect(await erc20Transfers('mainnet', WALLET)).toBeNull();
  });

  it('answers null when every provider fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 500 })));
    const { erc20Transfers } = await load('secret');
    expect(await erc20Transfers('mainnet', WALLET)).toBeNull();
  });

  it('reads an Alchemy RPC error as a failure, not an empty history', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (String(url).includes('blockscout') ? blocked() : json({ error: { message: 'rate limited' } }))));
    const { erc20Transfers } = await load('secret');
    expect(await erc20Transfers('mainnet', WALLET)).toBeNull();
  });

  it('goes on to Moralis when Blockscout and Alchemy both fail', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes('moralis')) return json(moralisBody);
      if (String(url).includes('alchemy')) return new Response('down', { status: 503 });
      return blocked();
    });
    vi.stubGlobal('fetch', fetchMock);
    const { erc20Transfers } = await load('a-key', 'm-key');
    const out = await erc20Transfers('mainnet', WALLET);
    expect(out!.map((t) => t.hash)).toEqual(['0xddd', '0xeee']);
    expect(out![0]).toMatchObject({ token: USDC, from: OTHER, to: WALLET, raw: 7_000_000n, decimals: 6, logIndex: 5 });
    const moralisCall = fetchMock.mock.calls.find(([u]) => String(u).includes('moralis'))!;
    expect(String(moralisCall[0])).toContain('/api/v2.2/' + WALLET + '/erc20/transfers');
    expect(String(moralisCall[0])).toContain('chain=base');
    expect((moralisCall[1]!.headers as Record<string, string>)['x-api-key']).toBe('m-key');
  });

  it('keeps going to Moralis while the first two are paused, without asking them again', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes('moralis')) return json(moralisBody);
      if (String(url).includes('alchemy')) return new Response('down', { status: 503 });
      return blocked();
    });
    vi.stubGlobal('fetch', fetchMock);
    const { erc20Transfers } = await load('a-key', 'm-key');
    await erc20Transfers('mainnet', WALLET);
    await erc20Transfers('mainnet', WALLET); // both open now
    const before = fetchMock.mock.calls.length;
    await erc20Transfers('mainnet', WALLET);
    const urls = fetchMock.mock.calls.slice(before).map(([u]) => String(u));
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain('moralis');
  });

  it('skips Moralis when no key is set', async () => {
    const fetchMock = vi.fn(async (_url: string) => blocked());
    vi.stubGlobal('fetch', fetchMock);
    const { erc20Transfers } = await load('a-key');
    expect(await erc20Transfers('mainnet', WALLET)).toBeNull();
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('moralis'))).toBe(false);
  });

  it('answers null when all three fail', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 500 })));
    const { erc20Transfers } = await load('a-key', 'm-key');
    expect(await erc20Transfers('mainnet', WALLET)).toBeNull();
  });
});
