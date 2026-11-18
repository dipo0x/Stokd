import type { BoostPool } from '@/lib/api';
import { useT, type T } from '@/lib/i18n';
import { SIcon } from './icons';

/** "2%" or "0.5%" from basis points (same as the app). */
const ratePct = (bps: number) => {
  const v = bps / 100;
  return `${Number.isInteger(v) ? v : v.toFixed(1)}%`;
};
/** USDC base units as a short dollar figure: "$412", "$5", "$0.20". */
const usdShort = (units: string) => {
  const v = Number(BigInt(units)) / 1_000_000;
  if (v >= 1000) return `$${(v / 1000).toFixed(1)}K`;
  return `$${v >= 10 ? Math.round(v) : Number(v.toFixed(2))}`;
};
/** "3d 4h", "5h 20m", "12m", or "ended". */
const timeLeft = (iso: string, t: T) => {
  const s = Math.floor((Date.parse(iso) - Date.now()) / 1000);
  if (s <= 0) return t('stock.boost.ended');
  const d = Math.floor(s / 86_400);
  const h = Math.floor((s % 86_400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d > 0 ? t('stock.boost.leftDH', { d, h }) : h > 0 ? t('stock.boost.leftHM', { h, m }) : t('stock.boost.leftM', { m: Math.max(1, m) });
};

/** A live boost pool for this stock: what a squad seat earns, how much is left, when it ends. Nothing without a pool. */
export function BoostCallout({ pools, ticker }: { pools: BoostPool[] | undefined; ticker: string }) {
  const t = useT();
  if (!pools || pools.length === 0) return null;
  const best = pools[0]!;
  const one = best.vestDays === 1;
  return (
    <section className="tm-card tm-boost">
      <div className="tm-boost-h">
        <span className="tm-boost-badge"><SIcon name="bolt" size={12} stroke={2.2} /> {t('stock.boost.badge')}</span>
        <b className="num">+{ratePct(best.rateBps)}</b>
      </div>
      <div className="tm-boost-t">{t('stock.boost.title', { symbol: ticker })}</div>
      <div className="tm-boost-s">
        {t('stock.boost.body', { symbol: ticker, rate: ratePct(best.rateBps), cap: usdShort(best.capPerBuyer) })}{' '}
        {t(one ? 'stock.boost.holdOne' : 'stock.boost.holdMany', { n: best.vestDays })}
      </div>
      <div className="tm-boost-stats num">
        <div><b>{usdShort(best.remaining)}</b><span>{t('stock.boost.leftInPool')}</span></div>
        <div><b>{timeLeft(best.endsAt, t)}</b><span>{t('stock.boost.untilEnds')}</span></div>
        <div><b>{t(one ? 'stock.boost.daysOne' : 'stock.boost.daysMany', { n: best.vestDays })}</b><span>{t('stock.boost.toUnlock')}</span></div>
      </div>
      {best.gate && <div className="tm-fine">{t('stock.boost.gated')}</div>}
      {pools.length > 1 && <div className="tm-fine">{t(pools.length === 2 ? 'stock.boost.morePoolsOne' : 'stock.boost.morePoolsMany', { n: pools.length - 1 })}</div>}
      <div className="tm-fine">{t(one ? 'stock.boost.forfeitOne' : 'stock.boost.forfeitMany', { n: best.vestDays })}</div>
    </section>
  );
}
