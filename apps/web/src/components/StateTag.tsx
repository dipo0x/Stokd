'use client';

import type { StockState } from '@/lib/api';
import { useT } from '@/lib/i18n';

/**
 * A quiet tag on list rows that can't be bought: "Not issued" (Coinbase hasn't minted any) or "No market"
 * (tokens exist, nothing on Base fills a buy). Buyable rows get nothing. Same rule as the app's StateTag.
 */
export function StateTag({ state }: { state?: StockState }) {
  const t = useT();
  if (state !== 'issued' && state !== 'not_issued') return null;
  return (
    <span
      style={{
        marginLeft: 6,
        padding: '1px 6px',
        borderRadius: 6,
        border: '1px solid var(--line2)',
        color: 'var(--mute)',
        fontSize: 10.5,
        fontWeight: 600,
        lineHeight: '15px',
        verticalAlign: 'middle',
        whiteSpace: 'nowrap',
      }}
    >
      {state === 'not_issued' ? t('stock.tag.notIssued') : t('stock.tag.issued')}
    </span>
  );
}
