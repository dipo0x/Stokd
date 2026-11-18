import type { RangeSummary } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { price } from './fmt';

/** Low on the left, high on the right, a marker where the price sits now. */
export function RangeMeter({ label, range, now }: { label: string; range: RangeSummary | null | undefined; now: number | null }) {
  const t = useT();
  if (!range) {
    return (
      <div className="tm-meter">
        <div className="tm-meter-k">{label}</div>
        <div className="tm-meter-track empty" />
        <div className="tm-meter-ends"><span>—</span><span>—</span></div>
      </div>
    );
  }
  const span = range.high - range.low || 1;
  const at = now == null ? null : Math.min(1, Math.max(0, (now - range.low) / span));
  const openAt = Math.min(1, Math.max(0, (range.open - range.low) / span));
  return (
    <div className="tm-meter">
      <div className="tm-meter-k">{label}</div>
      <div className="tm-meter-track">
        <i className="tm-meter-fill" style={{ left: `${Math.min(openAt, at ?? openAt) * 100}%`, width: `${Math.abs((at ?? openAt) - openAt) * 100}%` }} data-up={(at ?? openAt) >= openAt} />
        {at != null && <b style={{ left: `${at * 100}%` }} title={t('stock.chart.now', { price: price(now) })} />}
      </div>
      <div className="tm-meter-ends num"><span>{price(range.low)}</span><span>{price(range.high)}</span></div>
    </div>
  );
}
