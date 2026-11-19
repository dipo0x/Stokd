import { concat, encodeAbiParameters, keccak256, recoverAddress, toBytes, type Address, type Hex } from 'viem';
import { describe, expect, it } from 'vitest';

// A throwaway test key (Anvil's first account). env.ts reads process.env when first imported.
const KEY = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';
process.env.QUOTE_SIGNER_KEY = KEY;
const { quoteSignerAddress, signBuy, signFill } = await import('../../src/chain/quotes.js');

const SQUAD: Address = '0x00000000000000000000000000000000000000aa';
const ALLOWANCE: Address = '0x00000000000000000000000000000000000000bb';
const STOCK: Address = '0xb20000000000000000000078ee7ce2fe4908108c';

/** The digest exactly as SwapBase.sol builds it (domainSeparator() and _checkQuote), written out by hand. */
function contractDigest(chainId: number, contract: Address, structHash: Hex) {
  const domainType = keccak256(toBytes('EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)'));
  const domain = keccak256(
    encodeAbiParameters(
      [{ type: 'bytes32' }, { type: 'bytes32' }, { type: 'bytes32' }, { type: 'uint256' }, { type: 'address' }],
      [domainType, keccak256(toBytes('Stokd')), keccak256(toBytes('1')), BigInt(chainId), contract],
    ),
  );
  return keccak256(concat(['0x1901', domain, structHash]));
}

describe('quote key', () => {
  it('signs a fill the Squad contract will accept', async () => {
    const { deadline, signature } = await signFill({ chainId: 8453, squad: SQUAD, squadId: 7n, minStockOut: 123_456n });
    const typeHash = keccak256(toBytes('Fill(uint256 squadId,uint256 minStockOut,uint256 poolId,uint256 boostMinOut,uint64 deadline)'));
    const structHash = keccak256(
      encodeAbiParameters(
        [{ type: 'bytes32' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'uint64' }],
        [typeHash, 7n, 123_456n, 0n, 0n, BigInt(deadline)],
      ),
    );
    const signer = await recoverAddress({ hash: contractDigest(8453, SQUAD, structHash), signature });
    expect(signer).toBe(quoteSignerAddress);
    // Inside the contract's 10-minute ceiling.
    const life = Number(deadline) - Math.floor(Date.now() / 1000);
    expect(life).toBeGreaterThan(0);
    expect(life).toBeLessThanOrEqual(600);
  });

  it('signs a grant buy the Allowance contract will accept, with a fresh salt each time', async () => {
    const a = await signBuy({ chainId: 8453, allowance: ALLOWANCE, grantId: 3n, stock: STOCK, amount: 10_000_000n, minOut: 99n });
    const b = await signBuy({ chainId: 8453, allowance: ALLOWANCE, grantId: 3n, stock: STOCK, amount: 10_000_000n, minOut: 99n });
    expect(a.salt).not.toBe(b.salt);
    const typeHash = keccak256(toBytes('Buy(uint256 grantId,address stock,uint256 amount,uint256 minOut,uint256 salt,uint64 deadline)'));
    const structHash = keccak256(
      encodeAbiParameters(
        [{ type: 'bytes32' }, { type: 'uint256' }, { type: 'address' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'uint64' }],
        [typeHash, 3n, STOCK, 10_000_000n, 99n, BigInt(a.salt), BigInt(a.deadline)],
      ),
    );
    expect(await recoverAddress({ hash: contractDigest(8453, ALLOWANCE, structHash), signature: a.signature })).toBe(quoteSignerAddress);
  });

  it('a signature for one contract does not verify for another', async () => {
    const { deadline, signature } = await signFill({ chainId: 8453, squad: SQUAD, squadId: 1n, minStockOut: 1n });
    const typeHash = keccak256(toBytes('Fill(uint256 squadId,uint256 minStockOut,uint256 poolId,uint256 boostMinOut,uint64 deadline)'));
    const structHash = keccak256(
      encodeAbiParameters(
        [{ type: 'bytes32' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'uint64' }],
        [typeHash, 1n, 1n, 0n, 0n, BigInt(deadline)],
      ),
    );
    expect(await recoverAddress({ hash: contractDigest(8453, ALLOWANCE, structHash), signature })).not.toBe(quoteSignerAddress);
  });
});
