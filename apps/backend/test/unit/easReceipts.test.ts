import { decodeAbiParameters, encodeAbiParameters, encodeEventTopics, encodePacked, erc20Abi, keccak256, parseAbiParameters, type Hex } from 'viem';
import { describe, expect, it } from 'vitest';

import { withReceipt } from '../../src/receipts/index.js';
import { attestedUid, backoffSeconds, bumpedFees, deliveryTx, nextStep, readDelivery, usdcPaidBy, DEAD_AFTER_MS, STUCK_AFTER_MS, type SolanaTx } from '../../src/receipts/logic.js';
import { decodeReceipt, EAS_ADDRESS, easAbi, encodeReceipt, RECEIPT_SCHEMA, RECEIPT_SCHEMA_UID, type Receipt } from '../../src/receipts/schema.js';

const sample: Receipt = {
  orderId: `0x${'a1'.repeat(32)}`,
  ticker: 'NVDA',
  issuer: 'xstocks',
  chain: 'solana',
  token: 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh',
  amount: 135_123_456n,
  decimals: 8,
  usdcPaid: 25_000_000n,
  baseTx: `0x${'b2'.repeat(32)}`,
  solanaTx: '5'.repeat(88),
  deliveredTo: '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM',
  deliveredAt: 1_795_400_000n,
};

describe('receipt schema', () => {
  it('has the UID SchemaRegistry returned when register() was simulated on Base (eth_call, 23 Nov 2026)', () => {
    expect(RECEIPT_SCHEMA_UID).toBe('0x0c14c63be6e98aa274275b9cb599f10edb49d2211d97b148c3b2581403089060');
    expect(RECEIPT_SCHEMA_UID).toBe(keccak256(encodePacked(['string', 'address', 'bool'], [RECEIPT_SCHEMA, '0x0000000000000000000000000000000000000000', true])));
  });

  it('encodes data that viem decodes back field for field with the schema string itself', () => {
    const data = encodeReceipt(sample);
    const decoded = decodeAbiParameters(parseAbiParameters(RECEIPT_SCHEMA), data);
    expect(decoded).toEqual([
      sample.orderId,
      sample.ticker,
      sample.issuer,
      sample.chain,
      sample.token,
      sample.amount,
      sample.decimals,
      sample.usdcPaid,
      sample.baseTx,
      sample.solanaTx,
      sample.deliveredTo,
      sample.deliveredAt,
    ]);
    expect(decodeReceipt(data)).toEqual(sample);
  });

  it('matches an encoding built independently from the field list', () => {
    const types = 'bytes32,string,string,string,string,uint256,uint8,uint256,bytes32,string,string,uint64'.split(',').map((type) => ({ type }));
    const independent = encodeAbiParameters(types, Object.values(sample));
    expect(encodeReceipt(sample)).toBe(independent);
  });

  it('lowercases hashes and refuses values that would not read back the same', () => {
    expect(decodeReceipt(encodeReceipt({ ...sample, orderId: sample.orderId.toUpperCase().replace('0X', '0x') as Hex })).orderId).toBe(sample.orderId);
    expect(() => encodeReceipt({ ...sample, orderId: '0x1234' })).toThrow(/orderId/);
    expect(() => encodeReceipt({ ...sample, baseTx: '0xnothex' as Hex })).toThrow(/baseTx/);
    expect(() => encodeReceipt({ ...sample, decimals: 256 })).toThrow(/decimals/);
    expect(() => encodeReceipt({ ...sample, amount: 0n })).toThrow(/positive/);
  });
});

describe('what an earlier attempt became', () => {
  const base = { mined: null, txNonce: 7, latestNonce: 7, ageMs: 10_000 } as const;
  it('records a mined success and retries a mined revert', () => {
    expect(nextStep({ ...base, mined: 'success', latestNonce: 8 })).toBe('record');
    expect(nextStep({ ...base, mined: 'reverted', latestNonce: 8 })).toBe('reverted');
  });
  it('re-sends the same bytes while the nonce is open, and bumps fees on the same nonce once stuck', () => {
    expect(nextStep(base)).toBe('rebroadcast');
    expect(nextStep({ ...base, latestNonce: 3 })).toBe('rebroadcast');
    expect(nextStep({ ...base, ageMs: STUCK_AFTER_MS })).toBe('bump');
  });
  it('never signs a new nonce right after the old one was used: waits, then verifies first', () => {
    expect(nextStep({ ...base, latestNonce: 8 })).toBe('wait');
    expect(nextStep({ ...base, latestNonce: 8, ageMs: DEAD_AFTER_MS - 1 })).toBe('wait');
    expect(nextStep({ ...base, latestNonce: 8, ageMs: DEAD_AFTER_MS })).toBe('verify-then-resign');
  });
  it('backs off from 30 seconds to at most an hour', () => {
    expect([1, 2, 3, 4].map(backoffSeconds)).toEqual([30, 60, 120, 240]);
    expect(backoffSeconds(50)).toBe(3600);
  });
  it('raises replacement fees by more than the 10% nodes require', () => {
    const f = bumpedFees({ maxFeePerGas: 100n, maxPriorityFeePerGas: 10n }, { maxFeePerGas: 50n, maxPriorityFeePerGas: 1n });
    expect(f.maxFeePerGas).toBeGreaterThanOrEqual(111n);
    expect(f.maxPriorityFeePerGas).toBeGreaterThanOrEqual(12n);
    expect(bumpedFees({ maxFeePerGas: 100n, maxPriorityFeePerGas: 10n }, { maxFeePerGas: 900n, maxPriorityFeePerGas: 20n })).toEqual({ maxFeePerGas: 900n, maxPriorityFeePerGas: 20n });
  });
});

describe('reading the UID back from a mined transaction', () => {
  const attester = '0x00000000000000000000000000000000000a77e5' as const;
  const uid = `0x${'c3'.repeat(32)}` as Hex;
  const log = (from: Hex, schemaUID: Hex, address: string = EAS_ADDRESS) => ({
    address,
    topics: encodeEventTopics({ abi: easAbi, eventName: 'Attested', args: { recipient: `0x${'11'.repeat(20)}`, attester: from, schemaUID } }) as Hex[],
    data: encodeAbiParameters([{ type: 'bytes32' }], [uid]),
  });
  it('finds our Attested event and ignores others', () => {
    expect(attestedUid([log(attester, RECEIPT_SCHEMA_UID)], attester, RECEIPT_SCHEMA_UID)).toBe(uid);
    expect(attestedUid([log(`0x${'22'.repeat(20)}`, RECEIPT_SCHEMA_UID)], attester, RECEIPT_SCHEMA_UID)).toBeNull();
    expect(attestedUid([log(attester, `0x${'33'.repeat(32)}`)], attester, RECEIPT_SCHEMA_UID)).toBeNull();
    expect(attestedUid([log(attester, RECEIPT_SCHEMA_UID, `0x${'44'.repeat(20)}`)], attester, RECEIPT_SCHEMA_UID)).toBeNull();
  });
});

describe('reading who paid on Base', () => {
  const usdc = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
  const buyer = `0x${'ab'.repeat(20)}` as Hex;
  const other = `0x${'cd'.repeat(20)}` as Hex;
  const depository = `0x${'de'.repeat(20)}` as Hex;
  const transfer = (from: Hex, value: bigint, address = usdc) => ({
    address,
    topics: encodeEventTopics({ abi: erc20Abi, eventName: 'Transfer', args: { from, to: depository } }) as Hex[],
    data: encodeAbiParameters([{ type: 'uint256' }], [value]),
  });
  const approval = {
    address: usdc,
    topics: encodeEventTopics({ abi: erc20Abi, eventName: 'Approval', args: { owner: buyer, spender: depository } }) as Hex[],
    data: encodeAbiParameters([{ type: 'uint256' }], [10n ** 30n]),
  };
  it('sums only USDC Transfers out of the payer, whatever the address case', () => {
    const logs = [approval, transfer(buyer, 20_000_000n), transfer(buyer, 5_000_000n), transfer(other, 99_000_000n), transfer(buyer, 7n, `0x${'ee'.repeat(20)}`)];
    expect(usdcPaidBy(logs, buyer.toUpperCase().replace('0X', '0x'), usdc.toUpperCase().replace('0X', '0x'))).toBe(25_000_000n);
  });
  it('finds nothing paid in someone else\'s payment', () => {
    expect(usdcPaidBy([transfer(other, 25_000_000n)], buyer, usdc)).toBe(0n);
  });
});

describe('reading the delivery on Solana', () => {
  const mint = sample.token;
  const bal = (accountIndex: number, owner: string, amount: string, m = mint) => ({ accountIndex, mint: m, owner, uiTokenAmount: { amount, decimals: 8 } });
  const tx = (pre: ReturnType<typeof bal>[], post: ReturnType<typeof bal>[], err: unknown = null): SolanaTx => ({ blockTime: 1_795_400_000, meta: { err, preTokenBalances: pre, postTokenBalances: post } });

  it('reads the amount the buyer received, also into a new token account', () => {
    const t = tx([bal(1, 'SOLVER', '900000000')], [bal(1, 'SOLVER', '764876544'), bal(2, 'BUYER', '135123456')]);
    expect(readDelivery(t, mint, 'BUYER')).toEqual({ owner: 'BUYER', amount: 135_123_456n, decimals: 8, deliveredAt: 1_795_400_000, tokenAccount: null });
    const keyed = { ...t, transaction: { message: { accountKeys: [{ pubkey: 'FEE' }, { pubkey: 'SOLVER-ATA' }, { pubkey: 'BUYER-ATA' }] } } };
    expect(readDelivery(keyed, mint, 'BUYER')).toMatchObject({ tokenAccount: 'BUYER-ATA' });
  });
  it('counts no delivery to anyone but the buyer, even when only one address received the token', () => {
    const t = tx([], [bal(2, 'SOMEONE-ELSE', '135123456')]);
    expect(readDelivery(t, mint, 'BUYER')).toHaveProperty('problem');
    expect(readDelivery(t, mint, null)).toHaveProperty('problem');
  });
  it('counts only the increase when the buyer already held some', () => {
    const t = tx([bal(2, 'BUYER', '100')], [bal(2, 'BUYER', '350')]);
    expect(readDelivery(t, mint, 'BUYER')).toMatchObject({ amount: 250n });
  });
  it('refuses failed transactions, other tokens and ambiguous deliveries', () => {
    expect(readDelivery(tx([], [bal(2, 'BUYER', '5')], { InstructionError: [0, 'x'] }), mint, 'BUYER')).toHaveProperty('problem');
    expect(readDelivery(tx([], [bal(2, 'BUYER', '5', 'OTHERMINT')]), mint, 'BUYER')).toHaveProperty('problem');
    expect(readDelivery(tx([], [bal(2, 'A', '5'), bal(3, 'B', '5')]), mint, 'C')).toHaveProperty('problem');
  });
  it('uses the Jupiter swap as the delivery for Ondo orders', () => {
    expect(deliveryTx({ route: 'relay', solana_tx: 'R', jupiter: null })).toBe('R');
    expect(deliveryTx({ route: 'ondo', solana_tx: 'USDC-BRIDGE', jupiter: { signature: 'J' } })).toBe('J');
    expect(deliveryTx({ route: 'ondo', solana_tx: 'USDC-BRIDGE', jupiter: null })).toBeNull();
  });
});

describe('orders as the apps see them', () => {
  it('adds the easscan link once the receipt exists, and hides anything that is not a UID', () => {
    const uid = `0x${'d4'.repeat(32)}`;
    expect(withReceipt({ requestId: 'x', attestationUid: uid })).toEqual({ requestId: 'x', attestationUid: uid, attestationUrl: `https://base.easscan.org/attestation/view/${uid}`, tokenAccount: null });
    expect(withReceipt({ requestId: 'x', attestationUid: uid }, '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM').tokenAccount).toBe('9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM');
    expect(withReceipt({ requestId: 'x', attestationUid: uid }, '<script>').tokenAccount).toBeNull();
    expect(withReceipt({ requestId: 'x', attestationUid: null })).toMatchObject({ attestationUid: null, attestationUrl: null });
    expect(withReceipt({ requestId: 'x', attestationUid: 'pending' })).toMatchObject({ attestationUid: null, attestationUrl: null });
  });
});
