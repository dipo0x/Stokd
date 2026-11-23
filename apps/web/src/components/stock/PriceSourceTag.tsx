'use client';

import type { CSSProperties } from 'react';
import type { PriceInfo } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { priceSourceText, priceSourceTitle } from '@/lib/priceSource';

/**
 * The small line under a price that says what it is and when: "Chainlink NAV · 15:59 ET",
 * "NYSE last sale × 1.02 · Closed", "Share price · Nasdaq last sale · Closed" for a stock no token exists for.
 * Renders nothing when the price has no known source.
 */
export function PriceSourceTag({ price, notIssued, style, className }: { price: PriceInfo | null | undefined; notIssued?: boolean; style?: CSSProperties; className?: string }) {
  const t = useT();
  const text = priceSourceText(price, t, { notIssued });
  if (!text) return null;
  return (
    <span className={className ?? 'mute'} title={priceSourceTitle(price, t, { notIssued })} style={{ fontSize: 11, fontWeight: 500, whiteSpace: 'nowrap', ...style }}>
      {text}
    </span>
  );
}

/** The header's source line: the pool when the live pool price is shown, otherwise the page's own price. */
export function HeaderPriceSource({ price, live }: { price: PriceInfo | null | undefined; live: boolean }) {
  const shown: PriceInfo | null | undefined = live ? { value: '', updatedAt: new Date().toISOString(), change24hPct: null, spark: null, source: 'pool' } : price;
  return (
    <div style={{ marginTop: 4 }}>
      <PriceSourceTag price={shown} notIssued={!live && price?.basis === 'share'} />
    </div>
  );
}
