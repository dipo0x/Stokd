import { encodeAbiParameters, encodeEventTopics, erc20Abi, erc721Abi, parseAbi, type Hex, type TransactionReceipt } from 'viem';
import { describe, expect, it } from 'vitest';

import { ownTx } from '../../src/routes/email.js';

const WALLET = '0x' + 'ab'.repeat(20);
const OTHER = '0x' + 'cd'.repeat(20);
const BUNDLER = '0x' + 'ee'.repeat(20);
const EP06 = '0x5FF137D4b0FDCD49DcA30c7CF57E578a026d2789';
const EP07 = '0x0000000071727De22E5E9d8BAf0edAc6f37da032';
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';

const entryPointAbi = parseAbi([
  'event UserOperationEvent(bytes32 indexed userOpHash, address indexed sender, address indexed paymaster, uint256 nonce, bool success, uint256 actualGasCost, uint256 actualGasUsed)',
]);

type L = { address: string; topics: Hex[]; data: Hex };

function userOp(entryPoint: string, sender: string, success: boolean): L {
  return {
    address: entryPoint,
    topics: encodeEventTopics({
      abi: entryPointAbi,
      eventName: 'UserOperationEvent',
      args: { userOpHash: `0x${'12'.repeat(32)}`, sender: sender as Hex, paymaster: `0x${'00'.repeat(20)}` },
    }) as Hex[],
    data: encodeAbiParameters(
      [{ type: 'uint256' }, { type: 'bool' }, { type: 'uint256' }, { type: 'uint256' }],
      [1n, success, 21_000n, 100_000n],
    ),
  };
}

function erc20Transfer(from: string, to: string, value = 1_000_000n, token = USDC): L {
  return {
    address: token,
    topics: encodeEventTopics({ abi: erc20Abi, eventName: 'Transfer', args: { from: from as Hex, to: to as Hex } }) as Hex[],
    data: encodeAbiParameters([{ type: 'uint256' }], [value]),
  };
}

/** Same event signature as ERC-20 Transfer, but tokenId is indexed: four topics and no data. */
function erc721Transfer(from: string, to: string, tokenId = 7n): L {
  return {
    address: '0x' + '77'.repeat(20),
    topics: encodeEventTopics({ abi: erc721Abi, eventName: 'Transfer', args: { from: from as Hex, to: to as Hex, tokenId } }) as Hex[],
    data: '0x',
  };
}

function receipt(logs: L[], opts: { from?: string; status?: 'success' | 'reverted' } = {}): TransactionReceipt {
  return {
    from: opts.from ?? BUNDLER,
    status: opts.status ?? 'success',
    logs: logs.map((l, i) => ({ ...l, logIndex: i })),
  } as unknown as TransactionReceipt;
}

describe('ownTx', () => {
  it('a transaction sent by the wallet itself is its own, ok follows the status', () => {
    expect(ownTx(receipt([], { from: WALLET }), WALLET)).toEqual({ mine: true, ok: true });
    expect(ownTx(receipt([], { from: WALLET, status: 'reverted' }), WALLET)).toEqual({ mine: true, ok: false });
    // Checksummed `from` still matches the lowercased wallet.
    expect(ownTx(receipt([], { from: '0xABABABABABABABABABABABABABABABABABABABAB' }), WALLET).mine).toBe(true);
  });

  it('a bundled UserOperation from the wallet, through EntryPoint v0.6 or v0.7', () => {
    for (const ep of [EP06, EP07, EP06.toLowerCase()]) {
      expect(ownTx(receipt([userOp(ep, WALLET, true)]), WALLET), ep).toEqual({ mine: true, ok: true });
    }
  });

  it('the bundle succeeded but the wallet’s own operation reverted: mine, not ok', () => {
    expect(ownTx(receipt([userOp(EP07, WALLET, false)]), WALLET)).toEqual({ mine: true, ok: false });
    // Even when a token moved to the wallet in the same bundle.
    expect(ownTx(receipt([userOp(EP07, WALLET, false), erc20Transfer(OTHER, WALLET)]), WALLET)).toEqual({ mine: true, ok: false });
  });

  it('one of several operations from the wallet succeeded: ok', () => {
    expect(ownTx(receipt([userOp(EP07, WALLET, false), userOp(EP07, WALLET, true)]), WALLET)).toEqual({ mine: true, ok: true });
  });

  it('a reverted bundle is never ok', () => {
    expect(ownTx(receipt([userOp(EP06, WALLET, true)], { status: 'reverted' }), WALLET)).toEqual({ mine: true, ok: false });
  });

  it('someone else’s UserOperation is not the wallet’s', () => {
    expect(ownTx(receipt([userOp(EP07, OTHER, true)]), WALLET).mine).toBe(false);
  });

  it('a UserOperationEvent logged by a contract that is not an EntryPoint is ignored (spoof)', () => {
    const fake = { ...userOp(EP07, WALLET, true), address: '0x' + '99'.repeat(20) };
    expect(ownTx(receipt([fake]), WALLET).mine).toBe(false);
  });

  it('an ERC-20 transfer from or to the wallet makes it the wallet’s', () => {
    expect(ownTx(receipt([erc20Transfer(WALLET, OTHER)]), WALLET)).toEqual({ mine: true, ok: true });
    expect(ownTx(receipt([erc20Transfer(OTHER, WALLET)]), WALLET)).toEqual({ mine: true, ok: true });
    expect(ownTx(receipt([erc20Transfer(OTHER, BUNDLER)]), WALLET).mine).toBe(false);
  });

  it('an ERC-721 Transfer (same signature, tokenId indexed) does not count', () => {
    expect(ownTx(receipt([erc721Transfer(WALLET, OTHER)]), WALLET).mine).toBe(false);
    expect(ownTx(receipt([erc721Transfer(OTHER, WALLET)]), WALLET).mine).toBe(false);
  });

  it('garbage logs are skipped, not thrown on', () => {
    const junk: L[] = [
      { address: EP07, topics: [], data: '0x' },
      { address: EP07, topics: [`0x${'00'.repeat(32)}`], data: '0x1234' },
      { address: USDC, topics: [erc20Transfer(WALLET, OTHER).topics[0]!], data: '0x' },
      { ...erc20Transfer(WALLET, OTHER), data: '0x' }, // right topics, no value
    ];
    expect(() => ownTx(receipt(junk), WALLET)).not.toThrow();
    expect(ownTx(receipt(junk), WALLET).mine).toBe(false);
  });

  it('nothing tying it to the wallet: not mine', () => {
    expect(ownTx(receipt([]), WALLET)).toEqual({ mine: false, ok: true });
  });
});
