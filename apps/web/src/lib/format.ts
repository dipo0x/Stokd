export const usdc = (base: string | number | bigint, digits = 2) =>
  (Number(base) / 1e6).toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: digits, maximumFractionDigits: digits });

export const usd = (n: number | null | undefined, digits = 2) =>
  n == null ? '–' : n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: digits, maximumFractionDigits: digits });

export const compact = (n: number | null | undefined) =>
  n == null ? '–' : new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 }).format(n);

export const pct = (n: number | null | undefined) => (n == null ? '–' : `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`);

export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export function timeLeft(iso: string) {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return 'ended';
  const h = Math.floor(ms / 3.6e6);
  if (h >= 48) return `${Math.floor(h / 24)}d left`;
  if (h >= 1) return `${h}h left`;
  return `${Math.max(1, Math.floor(ms / 6e4))}m left`;
}
