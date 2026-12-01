'use client';

import { useState } from 'react';
import type { DexMarket, StockDetail } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { Alerts } from './Alerts';
import { bigUsd, isMint, marketTime, price, ratio, rich, short, signedPct, signedUsd, tickerOf, tone, usd } from './fmt';
import { SIcon } from './icons';
import type { Hover } from './PriceChart';
import { Sparkline } from './Sparkline';
import { HeaderPriceSource } from './PriceSourceTag';
import { MarketSessionChip, MarketSessionNote } from './MarketSession';
import { LogoImg } from '@/components/LogoImg';

type Props = {
  detail: StockDetail;
  market: DexMarket | null | undefined;
  live: { price: number | null; tick: 'up' | 'down' | null; points: { t: number; v: number }[] | null };
  spark: number[] | null;
  hover: Hover;
  watching: number | null;
  holders: number | null;
  openSquads: number | null;
  /** Bought on Solana with no Base market: no Base volume, holders or squads to show. */
  onSolana: boolean;
};

/** Name, live price, and the strip of numbers a trader checks first. */
export function StockHeader({ detail, market, live, spark, hover, watching, holders, openSquads, onSolana }: Props) {
  const { t, locale } = useI18n();
  const { stock, quote, stats, fundamentals: f } = detail;
  const ticker = tickerOf(stock.symbol);
  const [copied, setCopied] = useState(false);

  // Live pool price first (that is what a trade fills near), else the Chainlink NAV.
  const livePrice = market ? live.price ?? market.priceUsd : null;
  const isLive = livePrice != null;
  const shown = hover?.v ?? livePrice ?? quote?.nav ?? (detail.price ? Number(detail.price.value) : null);
  const changePct = isLive ? market?.change24hPct ?? null : quote?.change24hPct ?? detail.price?.change24hPct ?? null;
  const change = isLive
    ? changePct != null && livePrice != null ? livePrice - livePrice / (1 + changePct / 100) : null
    : quote?.change24h ?? (detail.price && changePct != null ? Number(detail.price.value) * (1 - 1 / (1 + changePct / 100)) : null);
  const premium = livePrice != null && quote?.nav ? ((livePrice - quote.nav) / quote.nav) * 100 : null;
  const sparkData = live.points && live.points.length > 2 ? live.points.map((p) => p.v) : spark;
  // A stock not on Base has no Chainlink NAV: its quote is the xStock's market price.
  const navless = isMint(stock.address);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(stock.address);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {}
  };

  const statsRow: { k: string; v: string; sub?: string; cls?: string; title?: string; hide?: boolean }[] = [
    navless
      ? { k: t('stock.chart.price'), v: price(quote?.nav), sub: quote ? signedPct(quote.change24hPct) : undefined, cls: tone(quote?.change24hPct) }
      : { k: t('stock.header.nav'), v: price(quote?.nav), sub: quote ? signedPct(quote.change24hPct) : undefined, cls: tone(quote?.change24hPct), title: t('stock.header.navTitle') },
    { k: t('stock.header.prevClose'), v: price(quote?.previous) },
    { k: t('stock.header.marketCap'), v: bigUsd(stats.marketCap) },
    { k: t('stock.header.pe'), v: ratio(stats.peRatio) },
    { k: t('stock.header.divYield'), v: stats.dividendYield != null ? `${stats.dividendYield.toFixed(2)}%` : '—' },
    { k: t('stock.header.eps'), v: usd(f?.ttm.eps) },
    { k: t('stock.header.volume'), v: bigUsd(market?.volume24hUsd), hide: onSolana },
    { k: t('stock.header.liquidity'), v: bigUsd(market?.liquidityUsd ?? detail.xstock?.liquidityUsd) },
    { k: t('stock.header.holders'), v: holders == null ? '—' : holders.toLocaleString('en-US'), hide: onSolana },
    { k: t('stock.header.openSquads'), v: openSquads == null ? '—' : String(openSquads), hide: onSolana },
  ].filter((s) => !s.hide);

  return (
    <section className="tm-card tm-head">
      <div className="tm-head-top">
        <div className="tm-id">
          <div className="tm-logo"><LogoImg icon={stock.icon} fallback={ticker.slice(0, 3)} /></div>
          <div className="tm-id-text">
            <div className="tm-id-line">
              <h1>{ticker}</h1>
              <span className="tm-chip">{t(onSolana ? 'stock.header.tokenizedSolana' : 'stock.header.tokenized')}</span>
              <MarketSessionChip />
              {watching != null && watching > 0 && (
                <span className="tm-chip ghost" title={t('stock.header.watchingTitle')}>
                  <SIcon name="eye" size={13} /> {rich(t('stock.header.watching'), { n: <span className="num">{watching}</span> })}
                </span>
              )}
            </div>
            <div className="tm-id-sub">
              <span>{detail.company?.name ?? stock.name}</span>
              <span className="tm-dotsep" />
              <button className="tm-addr" onClick={copy} title={t('stock.header.copyContract')}>
                {stock.symbol} · {short(stock.address)} <SIcon name={copied ? 'check' : 'copy'} size={12} />
              </button>
            </div>
          </div>
        </div>
        <div className="tm-head-tools">
          {/* Alerts follow the Chainlink NAV, which only a 0x token on Base has. */}
          {quote?.hasFeed && !navless && <Alerts address={stock.address} ticker={ticker} nav={quote.nav} />}
        </div>
      </div>

      <div className="tm-quote">
        <div>
          <div className={`tm-price num ${!hover && live.tick ? `flash-${live.tick}` : ''}`}>{price(shown)}</div>
          <div className="tm-move num">
            {hover ? (
              <span className="mute">{t('stock.header.timeET', { time: marketTime(hover.t, locale) })}</span>
            ) : (
              <>
                <span className={tone(changePct)}>{signedUsd(change)} ({signedPct(changePct)})</span>
                <span className="mute">{isLive ? t('stock.header.change24hPool') : navless ? t('stock.header.change24h') : !quote && detail.price?.source === 'nasdaq' ? t('price.vsPrevClose') : t('stock.header.change24hNav')}</span>
                {premium != null && (
                  <span className="tm-prem" title={t('stock.header.premiumTitle')}>
                    {rich(t(premium >= 0 ? 'stock.header.premium' : 'stock.header.discount'), { pct: <b className="num">{signedPct(premium, 1)}</b> })}
                  </span>
                )}
              </>
            )}
          </div>
          {!hover && !navless && <HeaderPriceSource price={detail.price} live={isLive} />}
          {!hover && <MarketSessionNote />}
        </div>
        <div className="tm-headspark">
          <Sparkline data={sparkData} up={(changePct ?? 0) >= 0} w={168} h={52} fill />
        </div>
      </div>

      <div className="tm-stats">
        {statsRow.map((s) => (
          <div key={s.k} className="tm-stat" title={s.title}>
            <div className="k">{s.k}</div>
            <div className="v num">
              {s.v}
              {s.sub && <span className={`tm-stat-sub ${s.cls ?? ''}`}>{s.sub}</span>}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
