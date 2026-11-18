'use client';

import { useQueries } from '@tanstack/react-query';
import { ApiError, api, type DexMarket } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { bigUsd, fromUnits, price, signedPct, tickerOf, tokenAmount, tone, venueName } from './fmt';
import { SIcon } from './icons';

const SIZES = [100, 1_000, 10_000];

/** The pool the stock trades in, and what real buys of three sizes would cost right now. */
export function PoolCard({ address, symbol, decimals, market, nav }: { address: string; symbol: string; decimals: number; market: DexMarket | null | undefined; nav: number | null }) {
  const t = useT();
  const ticker = tickerOf(symbol);
  const depth = useQueries({
    queries: SIZES.map((usd) => ({
      queryKey: ['depth', address, usd],
      queryFn: () => api.quote(address, 'buy', String(usd * 1_000_000)),
      enabled: !!market,
      staleTime: 45_000,
      refetchInterval: 60_000,
      retry: false,
    })),
  });

  if (market === undefined) return <section className="tm-card tm-pool"><div className="skel" style={{ height: 180 }} /></section>;
  if (market === null) return null;

  return (
    <section className="tm-card tm-pool">
      <div className="tm-card-h">
        <h2>{t('stock.pool.title')}</h2>
        <a className="tm-link sm" href={`https://dexscreener.com/base/${market.pair}`} target="_blank" rel="noreferrer">DexScreener <SIcon name="external" size={12} /></a>
      </div>
      <dl className="tm-kv">
        <div><dt>{t('stock.pool.venue')}</dt><dd>{venueName(market.dex)}</dd></div>
        <div><dt>{t('stock.pool.pair')}</dt><dd>{ticker} / USDC <span className="tm-mono">{market.pair.slice(0, 6)}…{market.pair.slice(-4)}</span></dd></div>
        <div><dt>{t('stock.pool.price')}</dt><dd className="num">{price(market.priceUsd)} <span className={tone(market.change24hPct)}>{signedPct(market.change24hPct)}</span></dd></div>
        <div><dt>{t('stock.pool.liquidity')}</dt><dd className="num">{bigUsd(market.liquidityUsd)}</dd></div>
        <div><dt>{t('stock.pool.volume')}</dt><dd className="num">{bigUsd(market.volume24hUsd)}</dd></div>
      </dl>

      <div className="tm-depth">
        <div className="tm-depth-h"><span>{t('stock.pool.buySize')}</span><span>{t('stock.pool.avgPrice')}</span><span>{t('stock.pool.impact')}</span></div>
        {SIZES.map((size, i) => {
          const q = depth[i]!;
          const out = q.data ? fromUnits(q.data.amountOut, decimals) : null;
          const avg = out ? size / out : null;
          const impact = q.data?.priceImpactPct == null ? null : Math.abs(q.data.priceImpactPct);
          const vsNav = avg != null && nav ? ((avg - nav) / nav) * 100 : null;
          const noLiq = q.error instanceof ApiError && q.error.status === 422;
          return (
            <div key={size} className="tm-depth-row" title={out ? t(vsNav != null ? 'stock.pool.depthTitleNav' : 'stock.pool.depthTitle', { amount: tokenAmount(out), symbol: ticker, usd: `$${size.toLocaleString('en-US')}`, pct: vsNav != null ? signedPct(vsNav, 1) : '' }) : undefined}>
              <span className="num">${size.toLocaleString('en-US')}</span>
              {q.isLoading ? (
                <span className="tm-depth-skel" />
              ) : noLiq ? (
                <span className="tm-depth-none">{t('stock.pool.noLiquidity')}</span>
              ) : q.error ? (
                <span className="tm-depth-none">{t('stock.pool.unavailable')}</span>
              ) : (
                <>
                  <span className="num">{price(avg)}</span>
                  <span className={`num tm-impact ${impact != null && impact > 2 ? 'down' : ''}`}>
                    <i style={{ width: `${Math.min(100, (impact ?? 0) * 10)}%` }} />
                    {impact == null ? '—' : `${impact.toFixed(2)}%`}
                  </span>
                </>
              )}
            </div>
          );
        })}
        <div className="tm-fine">{t('stock.pool.fine')}</div>
      </div>
    </section>
  );
}
