/**
 * Stokd's quote key: signs the minimum output for swaps paid with other people's money.
 *
 * Squad.fill and Allowance.buy let the caller choose the swap route, so they must not also choose the price
 * floor (contracts/src/SwapBase.sol). This key signs a floor only after the server has fetched an honest router
 * quote itself (the floor is that quote less the slippage the caller asked for, capped at 5%). Each signature
 * is good for five minutes, for one squad or one grant buy, on one contract and chain.
 *
 * The key is a hot key, so it holds no funds and can do nothing else: if it leaked, the contract owner
 * replaces it with setQuoteSigner. Unset, fills and grant buys are refused and nothing else changes.
 */
import { randomBytes } from 'node:crypto';

import type { Address, Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

import { env } from '../env.js';
import { HttpError } from '../http.js';

const account = env.QUOTE_SIGNER_KEY ? privateKeyToAccount(env.QUOTE_SIGNER_KEY as Hex) : null;

/** The address the contracts must be deployed with (their `quoteSigner`), or null when no key is set. */
export const quoteSignerAddress: Address | null = account?.address ?? null;

/** Must stay under the contracts' MAX_QUOTE_LIFE (10 minutes). */
const LIFE_S = 5 * 60;

function signer() {
  if (!account) throw new HttpError(503, 'quotes_off', 'Squad buys are not switched on for this server yet.');
  return account;
}

const domain = (chainId: number, verifyingContract: Address) => ({ name: 'Stokd', version: '1', chainId, verifyingContract }) as const;
const deadline = () => BigInt(Math.floor(Date.now() / 1000) + LIFE_S);

/** Signs Fill(squadId, minStockOut, poolId, boostMinOut, deadline) for the Squad contract. */
export async function signFill(opts: { chainId: number; squad: Address; squadId: bigint; minStockOut: bigint; poolId?: bigint; boostMinOut?: bigint }) {
  const message = {
    squadId: opts.squadId,
    minStockOut: opts.minStockOut,
    poolId: opts.poolId ?? 0n,
    boostMinOut: opts.boostMinOut ?? 0n,
    deadline: deadline(),
  };
  const signature = await signer().signTypedData({
    domain: domain(opts.chainId, opts.squad),
    primaryType: 'Fill',
    types: {
      Fill: [
        { name: 'squadId', type: 'uint256' },
        { name: 'minStockOut', type: 'uint256' },
        { name: 'poolId', type: 'uint256' },
        { name: 'boostMinOut', type: 'uint256' },
        { name: 'deadline', type: 'uint64' },
      ],
    },
    message,
  });
  return { deadline: message.deadline.toString(), signature };
}

/** Signs Buy(grantId, stock, amount, minOut, salt, deadline) for the Allowance contract. Each salt is random. */
export async function signBuy(opts: { chainId: number; allowance: Address; grantId: bigint; stock: Address; amount: bigint; minOut: bigint }) {
  const message = {
    grantId: opts.grantId,
    stock: opts.stock,
    amount: opts.amount,
    minOut: opts.minOut,
    salt: BigInt(`0x${randomBytes(32).toString('hex')}`),
    deadline: deadline(),
  };
  const signature = await signer().signTypedData({
    domain: domain(opts.chainId, opts.allowance),
    primaryType: 'Buy',
    types: {
      Buy: [
        { name: 'grantId', type: 'uint256' },
        { name: 'stock', type: 'address' },
        { name: 'amount', type: 'uint256' },
        { name: 'minOut', type: 'uint256' },
        { name: 'salt', type: 'uint256' },
        { name: 'deadline', type: 'uint64' },
      ],
    },
    message,
  });
  return { salt: message.salt.toString(), deadline: message.deadline.toString(), signature };
}
