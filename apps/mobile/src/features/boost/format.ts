import { t } from '@/lib/i18n';

/** "2%" or "0.5%" from basis points. */
export function ratePct(bps: number) {
  const v = bps / 100;
  return `${Number.isInteger(v) ? v : v.toFixed(1)}%`;
}

/** USDC base units as a short dollar figure: "$412", "$5", "$0.20". */
export function usdShort(units: string) {
  const v = Number(BigInt(units)) / 1_000_000;
  if (v >= 1000) return `$${(v / 1000).toFixed(1)}K`;
  return `$${v >= 10 ? Math.round(v) : v.toFixed(2).replace(/\.?0+$/, '')}`;
}

/** "3d 4h", "5h 20m", "12m", or "ended". */
export function timeLeft(iso: string, now = Date.now()) {
  const s = Math.floor((Date.parse(iso) - now) / 1000);
  if (s <= 0) return t('boost.time.ended');
  const d = Math.floor(s / 86_400);
  const h = Math.floor((s % 86_400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return t('boost.time.dh', { d, h });
  if (h > 0) return t('boost.time.hm', { h, m });
  return t('boost.time.m', { m: Math.max(1, m) });
}
