import { decodeEventLog, encodeFunctionData, erc20Abi, parseAbi, type Hex } from 'viem';

import type { AppConfig } from './api';
import { t } from './i18n';
import { squadClient, type Call } from './squadChain';

/** The Allowance contract: one person's USDC held for another to invest, under rules. Signatures from contracts/src/Allowance.sol. */
export const allowanceAbi = parseAbi([
  'function open(address member, uint256 deposit, uint256 weeklyCap, uint256 perBuyCap, address[] allowed) returns (uint256 grantId)',
  'function topUp(uint256 grantId, uint256 amount)',
  'function setRules(uint256 grantId, uint256 weeklyCap, uint256 perBuyCap, address[] allowed, bool allowAll)',
  'function approve(uint256 requestId, uint256 minOut, bytes swapData)',
  'function decline(uint256 requestId)',
  'function withdraw(uint256 grantId, uint256 amount)',
  'function close(uint256 grantId)',
  'function buy(uint256 grantId, address stock, uint256 amount, uint256 minOut, bytes swapData, uint256 salt, uint64 deadline, bytes signature)',
  'function request(uint256 grantId, address stock, uint256 amount) returns (uint256 requestId)',
  'function cancel(uint256 requestId)',
  'function remainingThisWeek(uint256 grantId) view returns (uint256)',
  'event GrantOpened(uint256 indexed grantId, address indexed sponsor, address indexed member, uint256 deposit, uint256 weeklyCap, uint256 perBuyCap, bool allowAll)',
]);

type Addr = `0x${string}`;

function contract(cfg: AppConfig): Addr {
  if (!cfg.allowance) throw new Error(t('errors.allowanceOff'));
  return cfg.allowance as Addr;
}

/** Approve USDC for the contract only when its allowance is short of `amount`. */
async function approveIfShort(cfg: AppConfig, owner: string, amount: bigint): Promise<Call[]> {
  if (amount === 0n) return [];
  if (!cfg.usdc) throw new Error(t('errors.usdcMissing'));
  const to = contract(cfg);
  const allowance = await squadClient(cfg).readContract({
    address: cfg.usdc as Addr,
    abi: erc20Abi,
    functionName: 'allowance',
    args: [owner as Addr, to],
  });
  if (allowance >= amount) return [];
  return [{ to: cfg.usdc, data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [to, amount] }) }];
}

export type OpenParams = {
  member: string;
  /** USDC base units; may be 0 to set the rules first. */
  deposit: bigint;
  /** 0 = no limit. */
  weeklyCap: bigint;
  /** 0 = no limit. */
  perBuyCap: bigint;
  /** Empty = any stock. */
  allowed: string[];
};

/** USDC approve (only if short) and `open`. */
export async function openCalls(cfg: AppConfig, owner: string, p: OpenParams): Promise<Call[]> {
  const to = contract(cfg);
  const calls = await approveIfShort(cfg, owner, p.deposit);
  calls.push({
    to,
    data: encodeFunctionData({
      abi: allowanceAbi,
      functionName: 'open',
      args: [p.member as Addr, p.deposit, p.weeklyCap, p.perBuyCap, p.allowed.map((a) => a as Addr)],
    }),
  });
  return calls;
}

/** USDC approve (only if short) and `topUp`. */
export async function topUpCalls(cfg: AppConfig, owner: string, grantId: string, amount: bigint): Promise<Call[]> {
  const to = contract(cfg);
  const calls = await approveIfShort(cfg, owner, amount);
  calls.push({ to, data: encodeFunctionData({ abi: allowanceAbi, functionName: 'topUp', args: [BigInt(grantId), amount] }) });
  return calls;
}

export function setRulesCall(cfg: AppConfig, grantId: string, weeklyCap: bigint, perBuyCap: bigint, allowed: string[], allowAll: boolean): Call {
  return {
    to: contract(cfg),
    data: encodeFunctionData({
      abi: allowanceAbi,
      functionName: 'setRules',
      args: [BigInt(grantId), weeklyCap, perBuyCap, allowed.map((a) => a as Addr), allowAll],
    }),
  };
}

/**
 * The member buys inside the rules, with what GET /v1/allowances/:id/swap returned: the router calldata and the
 * price floor signed by Stokd's quote key. The contract refuses any floor the key didn't sign, because the member
 * is spending the sponsor's money.
 */
export function buyCall(
  cfg: AppConfig,
  grantId: string,
  stock: string,
  amount: bigint,
  swap: { minOut: string; swapData: string; salt: string; deadline: string; signature: string },
): Call {
  return {
    to: contract(cfg),
    data: encodeFunctionData({
      abi: allowanceAbi,
      functionName: 'buy',
      args: [BigInt(grantId), stock as Addr, amount, BigInt(swap.minOut), swap.swapData as Hex, BigInt(swap.salt), BigInt(swap.deadline), swap.signature as Hex],
    }),
  };
}

/** The member asks for a buy outside the rules. */
export function requestCall(cfg: AppConfig, grantId: string, stock: string, amount: bigint): Call {
  return { to: contract(cfg), data: encodeFunctionData({ abi: allowanceAbi, functionName: 'request', args: [BigInt(grantId), stock as Addr, amount] }) };
}

/** The sponsor approves a request; this executes the buy. */
export function approveCall(cfg: AppConfig, requestId: string, minOut: bigint, swapData: string): Call {
  return { to: contract(cfg), data: encodeFunctionData({ abi: allowanceAbi, functionName: 'approve', args: [BigInt(requestId), minOut, swapData as Hex] }) };
}

export function declineCall(cfg: AppConfig, requestId: string): Call {
  return { to: contract(cfg), data: encodeFunctionData({ abi: allowanceAbi, functionName: 'decline', args: [BigInt(requestId)] }) };
}

export function withdrawCall(cfg: AppConfig, grantId: string, amount: bigint): Call {
  return { to: contract(cfg), data: encodeFunctionData({ abi: allowanceAbi, functionName: 'withdraw', args: [BigInt(grantId), amount] }) };
}

export function closeCall(cfg: AppConfig, grantId: string): Call {
  return { to: contract(cfg), data: encodeFunctionData({ abi: allowanceAbi, functionName: 'close', args: [BigInt(grantId)] }) };
}

export function cancelCall(cfg: AppConfig, requestId: string): Call {
  return { to: contract(cfg), data: encodeFunctionData({ abi: allowanceAbi, functionName: 'cancel', args: [BigInt(requestId)] }) };
}

/** The grant id a just-mined `open` transaction created, read from its GrantOpened log. Null if the log isn't there. */
export async function grantIdFromTx(cfg: AppConfig, hash: string): Promise<string | null> {
  const to = contract(cfg).toLowerCase();
  const receipt = await squadClient(cfg).getTransactionReceipt({ hash: hash as Hex });
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== to) continue;
    try {
      const ev = decodeEventLog({ abi: allowanceAbi, data: log.data, topics: log.topics });
      if (ev.eventName === 'GrantOpened') return ev.args.grantId.toString();
    } catch {
      // Another event from the contract; keep looking.
    }
  }
  return null;
}
