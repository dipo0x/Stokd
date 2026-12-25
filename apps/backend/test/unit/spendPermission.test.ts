import { beforeEach, describe, expect, it, vi } from 'vitest';

const readContract = vi.fn();
const verifyTypedData = vi.fn();
vi.mock('../../src/chain/client.js', () => ({ publicClient: { chain: { id: 8453 }, readContract, verifyTypedData } }));

const { SPEND_PERMISSION_MANAGER, spendPermissionHash, verifySpendPermission } = await import('../../src/chain/spendPermission.js');
const { agentLimitsBody, limitsProblem } = await import('../../src/routes/agents.js');
import type { SpendPermission } from '../../src/chain/spendPermission.js';

/**
 * Fixed vector. SpendPermissionManager.getHash on Base mainnet (0xf85210B21cC50302F477BA56686d2019dC9b67Ad,
 * chain 8453) returns exactly this for the permission below; checked against the live contract on
 * 2026-11-18 with an eth_call, and our local EIP-712 hash matched it.
 */
const VECTOR: SpendPermission = {
  account: '0x1111111111111111111111111111111111111111',
  spender: '0x2222222222222222222222222222222222222222',
  token: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913',
  allowance: 100_000_000n,
  period: 86_400,
  start: 1_763_400_000,
  end: 281_474_976_710_655,
  salt: 123_456_789n,
  extraData: '0x',
};
const MAINNET_GET_HASH = '0xe3ab296a116874c6f710088b9b8f83aff3d0325b628dd5d2704ae25be6ed8c94';

describe('spendPermissionHash', () => {
  it('matches SpendPermissionManager.getHash on Base mainnet for a fixed permission', () => {
    expect(SPEND_PERMISSION_MANAGER).toBe('0xf85210B21cC50302F477BA56686d2019dC9b67Ad');
    expect(spendPermissionHash(VECTOR, 8453)).toBe(MAINNET_GET_HASH);
  });

  it('does not care how the addresses are cased', () => {
    expect(spendPermissionHash({ ...VECTOR, token: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' }, 8453)).toBe(MAINNET_GET_HASH);
  });

  it('changes with every field and with the chain', () => {
    const variants: Partial<SpendPermission>[] = [
      { account: '0x1111111111111111111111111111111111111112' },
      { spender: '0x2222222222222222222222222222222222222223' },
      { token: '0x0000000000000000000000000000000000000001' },
      { allowance: 100_000_001n },
      { period: 86_401 },
      { start: 1_763_400_001 },
      { end: 281_474_976_710_654 },
      { salt: 123_456_790n },
      { extraData: '0x00' },
    ];
    const seen = new Set([MAINNET_GET_HASH]);
    for (const v of variants) {
      const h = spendPermissionHash({ ...VECTOR, ...v }, 8453);
      expect(seen.has(h), JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x))).toBe(false);
      seen.add(h);
    }
    expect(spendPermissionHash(VECTOR, 84532)).not.toBe(MAINNET_GET_HASH);
  });
});

describe('verifySpendPermission (chain mocked)', () => {
  const sig = '0x' + '11'.repeat(65);
  beforeEach(() => {
    readContract.mockReset().mockImplementation(async ({ functionName }: { functionName: string }) =>
      functionName === 'getHash' ? MAINNET_GET_HASH : false,
    );
    verifyTypedData.mockReset().mockResolvedValue(true);
  });

  it('ok when hash, signature and revocation all check out', async () => {
    expect(await verifySpendPermission({ permission: VECTOR, signature: sig as `0x${string}`, claimedHash: MAINNET_GET_HASH })).toEqual({
      ok: true,
      hash: MAINNET_GET_HASH,
      approvedOnChain: false,
    });
  });

  it('refuses a claimed hash that is not this permission’s, before any chain call', async () => {
    const r = await verifySpendPermission({ permission: VECTOR, signature: sig as `0x${string}`, claimedHash: `0x${'00'.repeat(32)}` });
    expect(r).toEqual({ ok: false, reason: 'hash_mismatch' });
    expect(readContract).not.toHaveBeenCalled();
  });

  it('refuses when the contract hashes it differently', async () => {
    readContract.mockImplementation(async ({ functionName }: { functionName: string }) => (functionName === 'getHash' ? `0x${'ab'.repeat(32)}` : false));
    expect(await verifySpendPermission({ permission: VECTOR, signature: sig as `0x${string}` })).toEqual({ ok: false, reason: 'hash_mismatch' });
  });

  it('refuses a revoked permission and a bad signature', async () => {
    readContract.mockImplementation(async ({ functionName }: { functionName: string }) =>
      functionName === 'getHash' ? MAINNET_GET_HASH : functionName === 'isRevoked',
    );
    expect(await verifySpendPermission({ permission: VECTOR, signature: sig as `0x${string}` })).toEqual({ ok: false, reason: 'revoked' });
    readContract.mockImplementation(async ({ functionName }: { functionName: string }) => (functionName === 'getHash' ? MAINNET_GET_HASH : false));
    verifyTypedData.mockResolvedValue(false);
    expect(await verifySpendPermission({ permission: VECTOR, signature: sig as `0x${string}` })).toEqual({ ok: false, reason: 'invalid_signature' });
  });

  it('checks the signature against the permission’s own account', async () => {
    await verifySpendPermission({ permission: VECTOR, signature: sig as `0x${string}` });
    expect(verifyTypedData.mock.calls[0]![0].address).toBe(VECTOR.account);
  });

  it('lets RPC failures throw (the route answers 503)', async () => {
    readContract.mockRejectedValue(new Error('rpc down'));
    await expect(verifySpendPermission({ permission: VECTOR, signature: sig as `0x${string}` })).rejects.toThrow('rpc down');
  });
});

describe('agent-limits body', () => {
  const NOW = 1_800_000_000;
  const ctx = {
    address: VECTOR.account,
    spender: VECTOR.spender,
    usdc: VECTOR.token,
    squadChainId: 8453,
    rpcChainId: 8453,
    nowS: NOW,
  };
  const body = (over: Record<string, unknown> = {}, perm: Record<string, unknown> = {}) => ({
    perTrade: '10000000',
    daily: '100000000',
    permission: {
      signature: '0x' + '11'.repeat(65),
      permissionHash: MAINNET_GET_HASH,
      chainId: 8453,
      permission: {
        account: '0x1111111111111111111111111111111111111111',
        spender: '0x2222222222222222222222222222222222222222',
        token: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
        allowance: '100000000',
        period: 86_400,
        start: NOW - 60,
        end: 281_474_976_710_655,
        salt: '123456789',
        extraData: '0x',
        ...perm,
      },
    },
    ...over,
  });
  const ok = (b: unknown) => agentLimitsBody.safeParse(b).success;
  const problem = (b: ReturnType<typeof body>, c = ctx) => limitsProblem(agentLimitsBody.parse(b), c);

  it('accepts a well-formed body, lowercasing addresses and dropping unknown keys', () => {
    const parsed = agentLimitsBody.parse({ ...body(), admin: true });
    expect(parsed.permission.permission.token).toBe(VECTOR.token);
    expect('admin' in parsed).toBe(false);
    expect(problem(body())).toBeNull();
  });

  it('refuses malformed amounts', () => {
    for (const v of ['', '-1', '1.5', '1e6', '0x10', ' 1', '1'.repeat(21)]) {
      expect(ok(body({ perTrade: v })), `perTrade ${v}`).toBe(false);
      expect(ok(body({ daily: v })), `daily ${v}`).toBe(false);
      expect(ok(body({}, { allowance: v })), `allowance ${v}`).toBe(false);
    }
    expect(ok(body({ perTrade: 10 }))).toBe(false); // a number, not text
    expect(ok(body({ perTrade: '9'.repeat(20) }))).toBe(true); // 20 digits is the ceiling
  });

  it('refuses malformed signatures, hashes, salts and extra data', () => {
    expect(ok(body({ permission: { ...body().permission, signature: '0x' } }))).toBe(false);
    expect(ok(body({ permission: { ...body().permission, signature: '0x123' } }))).toBe(false); // odd length
    expect(ok(body({ permission: { ...body().permission, signature: 'abcd' } }))).toBe(false);
    expect(ok(body({ permission: { ...body().permission, signature: '0x' + '1'.repeat(20_000) } }))).toBe(false);
    expect(ok(body({ permission: { ...body().permission, permissionHash: '0x1234' } }))).toBe(false);
    const { permissionHash: _h, ...noHash } = body().permission;
    expect(ok(body({ permission: noHash }))).toBe(false);
    expect(ok(body({}, { salt: '0x' + 'f'.repeat(65) }))).toBe(false);
    expect(ok(body({}, { salt: '1'.repeat(79) }))).toBe(false);
    expect(ok(body({}, { salt: '0xff' }))).toBe(true);
    expect(ok(body({}, { extraData: '0x0' }))).toBe(false);
    expect(ok(body({}, { account: '0x1234' }))).toBe(false);
  });

  it('refuses times outside uint48 and non-integers', () => {
    expect(ok(body({}, { end: 2 ** 48 }))).toBe(false);
    expect(ok(body({}, { end: 2 ** 48 - 1 }))).toBe(true);
    expect(ok(body({}, { start: -1 }))).toBe(false);
    expect(ok(body({}, { period: 86_400.5 }))).toBe(false);
    expect(ok(body({ permission: { ...body().permission, chainId: 8453.1 } }))).toBe(false);
  });

  it('refuses a permission for someone else, another spender or another token', () => {
    expect(problem(body({}, { account: '0x' + '33'.repeat(20) }))?.message).toMatch(/another wallet/);
    expect(problem(body({}, { spender: '0x' + '33'.repeat(20) }))?.message).toMatch(/not for Stokd/);
    expect(problem(body({}, { token: '0x' + '33'.repeat(20) }))?.message).toMatch(/not in USDC/);
  });

  it('compares wallet, spender and token case-insensitively', () => {
    expect(problem(body(), { ...ctx, address: ctx.address.toUpperCase().replace('0X', '0x') as `0x${string}`, usdc: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' })).toBeNull();
  });

  it('needs a daily period and the signed cap to equal the daily cap', () => {
    expect(problem(body({}, { period: 3600 }))?.message).toMatch(/daily/);
    expect(problem(body({ daily: '100000001' }, { allowance: '100000000' }))?.message).toMatch(/doesn’t match/);
    // Same number, different text: refused rather than guessed at.
    expect(problem(body({ daily: '0100000000' }, { allowance: '100000000' }))?.message).toMatch(/doesn’t match/);
  });

  it('needs the squad chain on both the permission and the RPC', () => {
    expect(problem(body({ permission: { ...body().permission, chainId: 84532 } }))?.message).toMatch(/another network/);
    expect(problem(body(), { ...ctx, rpcChainId: 84532 })?.message).toMatch(/another network/);
  });

  it('needs the permission to be live now (start within an hour, end in the future and after start)', () => {
    expect(problem(body({}, { end: NOW }))?.message).toMatch(/already ended/);
    expect(problem(body({}, { start: NOW + 100, end: NOW + 100 }))?.message).toMatch(/already ended/);
    expect(problem(body({}, { start: NOW + 3601 }))?.message).toMatch(/doesn’t start yet/);
    expect(problem(body({}, { start: NOW + 3600 }))).toBeNull();
  });

  it('per buy must be above zero and no more than the daily cap', () => {
    expect(problem(body({ perTrade: '0' }))?.code).toBe('bad_limits');
    expect(problem(body({ perTrade: '100000001' }))?.code).toBe('bad_limits');
    expect(problem(body({ perTrade: '100000000' }))).toBeNull();
    expect(problem(body({ perTrade: '1' }))).toBeNull();
  });

  it('every problem is a 422', () => {
    for (const b of [body({ perTrade: '0' }), body({}, { period: 1 }), body({}, { end: 1 })]) expect(problem(b)?.status).toBe(422);
  });
});
