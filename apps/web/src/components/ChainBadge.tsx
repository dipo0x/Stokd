'use client';

import { useId } from 'react';
import type { Chain } from '@/lib/api';
import { useT } from '@/lib/i18n';

/**
 * The one hint of where a stock is bought: Base's blue square or Solana's three bars. Every list shows it the
 * same way, so a stock bought on Solana sits beside one bought on Base without a section of its own.
 */
export function ChainBadge({ chain, size = 12 }: { chain: Chain; size?: number }) {
  const t = useT();
  // Each badge needs its own gradient id: a shared one breaks when the first badge on the page is hidden.
  // useId's characters aren't all valid in url(#…), so keep only the safe ones.
  const id = `sol${useId().replace(/[^\w-]/g, '')}`;
  const label = t(chain === 'solana' ? 'stock.chain.solana' : 'stock.chain.base');
  return (
    <span className="chain-badge" role="img" aria-label={label} title={label}>
      {chain === 'solana' ? (
        <svg width={size} height={size} viewBox="0 0 398 312" aria-hidden="true">
          <defs>
            <linearGradient id={id} x1="0" y1="1" x2="1" y2="0">
              <stop offset="0" stopColor="#9945FF" />
              <stop offset="1" stopColor="#14F195" />
            </linearGradient>
          </defs>
          <g fill={`url(#${id})`}>
            <path d="M64.6 237.9c2.4-2.4 5.7-3.8 9.2-3.8h317.4c5.8 0 8.7 7 4.6 11.1l-62.7 62.7c-2.4 2.4-5.7 3.8-9.2 3.8H6.5c-5.8 0-8.7-7-4.6-11.1z" />
            <path d="M64.6 3.8C67.1 1.4 70.4 0 73.8 0h317.4c5.8 0 8.7 7 4.6 11.1l-62.7 62.7c-2.4 2.4-5.7 3.8-9.2 3.8H6.5c-5.8 0-8.7-7-4.6-11.1z" />
            <path d="M333.1 120.1c-2.4-2.4-5.7-3.8-9.2-3.8H6.5c-5.8 0-8.7 7-4.6 11.1l62.7 62.7c2.4 2.4 5.7 3.8 9.2 3.8h317.4c5.8 0 8.7-7 4.6-11.1z" />
          </g>
        </svg>
      ) : (
        <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
          <rect width="16" height="16" rx="3.5" fill="#0052FF" />
        </svg>
      )}
    </span>
  );
}
