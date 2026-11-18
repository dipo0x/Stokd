/**
 * Base Account spend permissions, checked the way Coinbase's SpendPermissionManager checks them.
 *
 * The web app calls `requestSpendPermission` from `@base-org/account/spend-permission` (2.6.0), which has the
 * wallet sign EIP-712 typed data (eth_signTypedData_v4) over the struct below, under the domain
 * { name: 'Spend Permission Manager', version: '1', chainId, verifyingContract: SpendPermissionManager }.
 * The address, domain and types are copied from the SDK (sign/base-account/utils/constants.js and
 * interface/public-utilities/spend-permission/utils.js). The contract's getHash(permission) is that same
 * EIP-712 digest, which is also what the account's isValidSignature is asked about on chain.
 */
import { type Address, type Hex, hashTypedData } from 'viem';

import { publicClient } from './client.js';

/** Coinbase SpendPermissionManager, the same address on Base mainnet and Base Sepolia. */
export const SPEND_PERMISSION_MANAGER: Address = '0xf85210B21cC50302F477BA56686d2019dC9b67Ad';

export const SPEND_PERMISSION_TYPES = {
  SpendPermission: [
    { name: 'account', type: 'address' },
    { name: 'spender', type: 'address' },
    { name: 'token', type: 'address' },
    { name: 'allowance', type: 'uint160' },
    { name: 'period', type: 'uint48' },
    { name: 'start', type: 'uint48' },
    { name: 'end', type: 'uint48' },
    { name: 'salt', type: 'uint256' },
    { name: 'extraData', type: 'bytes' },
  ],
} as const;

export type SpendPermission = {
  account: Address;
  spender: Address;
  token: Address;
  allowance: bigint;
  period: number;
  start: number;
  end: number;
  salt: bigint;
  extraData: Hex;
};

const permissionTuple = {
  name: 'spendPermission',
  type: 'tuple',
  components: SPEND_PERMISSION_TYPES.SpendPermission,
} as const;

const managerAbi = [
  { type: 'function', name: 'getHash', stateMutability: 'view', inputs: [permissionTuple], outputs: [{ name: '', type: 'bytes32' }] },
  { type: 'function', name: 'isApproved', stateMutability: 'view', inputs: [permissionTuple], outputs: [{ name: '', type: 'bool' }] },
  { type: 'function', name: 'isRevoked', stateMutability: 'view', inputs: [permissionTuple], outputs: [{ name: '', type: 'bool' }] },
] as const;

const typedData = (permission: SpendPermission, chainId: number) =>
  ({
    domain: { name: 'Spend Permission Manager', version: '1', chainId, verifyingContract: SPEND_PERMISSION_MANAGER },
    types: SPEND_PERMISSION_TYPES,
    primaryType: 'SpendPermission',
    message: permission,
  }) as const;

/** The EIP-712 digest SpendPermissionManager.getHash returns for this permission. */
export const spendPermissionHash = (permission: SpendPermission, chainId: number): Hex =>
  hashTypedData(typedData(permission, chainId));

export type SpendPermissionCheck =
  | { ok: true; hash: Hex; approvedOnChain: boolean }
  | { ok: false; reason: 'hash_mismatch' | 'invalid_signature' | 'revoked' };

/**
 * Checks a signed spend permission against the chain the backend is connected to:
 *  - the EIP-712 hash, recomputed here, equals the contract's getHash (and the client's claimed hash, if given);
 *  - the signature is the account's (viem handles EOAs, ERC-1271 smart accounts and ERC-6492 undeployed ones);
 *  - it hasn't been revoked on chain. Approval on chain is reported, not required: the web flow only signs,
 *    and the spender approves it with the signature the first time it spends.
 * RPC failures throw; the caller decides how to surface them.
 */
export async function verifySpendPermission(input: {
  permission: SpendPermission;
  signature: Hex;
  claimedHash?: Hex;
}): Promise<SpendPermissionCheck> {
  const chainId = publicClient.chain.id;
  const hash = spendPermissionHash(input.permission, chainId);
  if (input.claimedHash && input.claimedHash.toLowerCase() !== hash.toLowerCase()) return { ok: false, reason: 'hash_mismatch' };

  const manager = { address: SPEND_PERMISSION_MANAGER, abi: managerAbi, args: [input.permission] } as const;
  const [onChainHash, approved, revoked, signed] = await Promise.all([
    publicClient.readContract({ ...manager, functionName: 'getHash' }),
    publicClient.readContract({ ...manager, functionName: 'isApproved' }),
    publicClient.readContract({ ...manager, functionName: 'isRevoked' }),
    publicClient.verifyTypedData({ address: input.permission.account, signature: input.signature, ...typedData(input.permission, chainId) }),
  ]);
  if (onChainHash.toLowerCase() !== hash.toLowerCase()) return { ok: false, reason: 'hash_mismatch' };
  if (revoked) return { ok: false, reason: 'revoked' };
  if (!signed) return { ok: false, reason: 'invalid_signature' };
  return { ok: true, hash, approvedOnChain: approved };
}
