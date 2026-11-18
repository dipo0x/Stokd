import type { AllowanceView, PublicUser } from '@/lib/api';
import { useQuery } from '@/lib/cache';
import { queries } from '@/lib/queries';

/** "@handle", or a short address for someone without one. */
export const nameOf = (u: PublicUser) => (u.handle ? `@${u.handle}` : `${u.address.slice(0, 6)}…${u.address.slice(-4)}`);

export const hasWeeklyCap = (g: AllowanceView) => BigInt(g.weeklyCap) > 0n;
export const hasPerBuyCap = (g: AllowanceView) => BigInt(g.perBuyCap) > 0n;

const min = (a: bigint, b: bigint) => (a < b ? a : b);

/** The most the member can spend right now without asking: the balance, capped by what's left this week. */
export function toInvestNow(g: AllowanceView): bigint {
  const balance = BigInt(g.balance);
  return hasWeeklyCap(g) ? min(balance, BigInt(g.remainingThisWeek)) : balance;
}

/** The most one buy can be without asking. */
export function maxDirectBuy(g: AllowanceView): bigint {
  const now = toInvestNow(g);
  return hasPerBuyCap(g) ? min(now, BigInt(g.perBuyCap)) : now;
}

export const stockAllowed = (g: AllowanceView, stock: string) => g.allowAll || g.allowed.some((s) => s.address.toLowerCase() === stock.toLowerCase());

export type RuleCheck = { ok: true } | { ok: false; reason: 'balance' | 'stock' | 'perBuy' | 'weekly' };

/** Whether a buy of `amount` USDC in `stock` passes the grant's rules on the client, mirroring the contract's checks. */
export function checkRules(g: AllowanceView, stock: string, amount: bigint): RuleCheck {
  if (amount > BigInt(g.balance)) return { ok: false, reason: 'balance' };
  if (!stockAllowed(g, stock)) return { ok: false, reason: 'stock' };
  if (hasPerBuyCap(g) && amount > BigInt(g.perBuyCap)) return { ok: false, reason: 'perBuy' };
  if (hasWeeklyCap(g) && amount > BigInt(g.remainingThisWeek)) return { ok: false, reason: 'weekly' };
  return { ok: true };
}

/** Open grants the signed-in wallet receives and funds. Empty lists until the first load, or when the server has none. */
export function useAllowances() {
  const q = useQuery(queries.myAllowances());
  const received = (q.data?.received ?? []).filter((g) => !g.closed);
  const sponsored = (q.data?.sponsored ?? []).filter((g) => !g.closed);
  return { received, sponsored, loaded: q.data !== undefined, refresh: q.refresh };
}
