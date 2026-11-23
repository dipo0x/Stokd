'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, type ChartPoint, type ChartRange, type RangeSummary, type StockDetail } from '@/lib/api';
import { useI18n, type Key } from '@/lib/i18n';
import { PriceChart, type ChartType, type Hover } from './PriceChart';
import { RangeMeter } from './RangeMeter';
import { chartSourceText } from '@/lib/priceSource';
import { isMint, marketTime, price, signedPct, signedUsd, tone, usMarketOpen, venueName } from './fmt';

const RANGES: { id: ChartRange; label: Key; caption: Key }[] = [
  { id: '1D', label: 'stock.chart.range1D', caption: 'stock.chart.pastDay' },
  { id: '1W', label: 'stock.chart.range1W', caption: 'stock.chart.pastWeek' },
  { id: '1M', label: 'stock.chart.range1M', caption: 'stock.chart.pastMonth' },
  { id: 'ALL', label: 'stock.chart.rangeAll', caption: 'stock.chart.sinceListing' },
];
const TYPE_KEY = 'stokd:chart-type';

function summarize(points: ChartPoint[]): RangeSummary {
  const first = points[0]!.v;
  const last = points.at(-1)!.v;
  const vals = points.map((p) => p.v);
  return { open: first, high: Math.max(...vals), low: Math.min(...vals), change: last - first, changePct: ((last - first) / first) * 100 };
}

type Props = {
  address: string;
  detail: StockDetail;
  tradable: boolean;
  /** Bought on Solana: no Base pool, so no live view. */
  onSolana: boolean;
  live: { points: ChartPoint[] | null; loading: boolean; dex: string | null };
  onHover: (h: Hover) => void;
  hover: Hover;
};

export function ChartCard({ address, detail, tradable, onSolana, live, onHover, hover }: Props) {
  const { t, locale } = useI18n();
  const [view, setView] = useState<'chart' | 'live'>('chart');
  const [picked, setPicked] = useState(false);
  const [range, setRange] = useState<ChartRange>('1D');
  const [type, setType] = useState<ChartType>('candles');
  const [tall, setTall] = useState(false);
  const quote = detail.quote;
  // No Chainlink feed: the page's chart comes from the token's pool or the underlying share (detail.chart.source).
  const hasChart = !!quote?.hasFeed || !!detail.chart.source;

  // Tradable stocks open on the live pool chart, as in the app, unless the person already chose.
  useEffect(() => {
    if (tradable && !picked) setView('live');
  }, [tradable, picked]);
  useEffect(() => {
    try {
      const t = localStorage.getItem(TYPE_KEY);
      if (t === 'candles' || t === 'area') setType(t);
    } catch {}
  }, []);
  const pickType = (t: ChartType) => {
    setType(t);
    try {
      localStorage.setItem(TYPE_KEY, t);
    } catch {}
  };

  const other = useQuery({
    queryKey: ['chart', address, range],
    queryFn: () => api.chart(address, range),
    enabled: view === 'chart' && range !== '1D' && hasChart,
    staleTime: 60_000,
  });

  const liveOk = view === 'live' && !!live.points && live.points.length > 1;
  const fellBack = view === 'live' && !liveOk && !live.loading;
  let points: ChartPoint[] | null = null;
  let summary: RangeSummary | null = null;
  let loading = false;
  if (liveOk) {
    points = live.points;
    summary = summarize(live.points!);
  } else if (view === 'live' && live.loading) {
    loading = true;
  } else if (view === 'live' || range === '1D') {
    points = detail.chart.points;
    summary = quote?.day ?? (points && points.length > 1 ? summarize(points) : null);
  } else {
    points = other.data?.points ?? null;
    summary = other.data?.summary ?? (points && points.length > 1 ? summarize(points) : null);
    loading = other.isLoading;
  }
  const hasPoints = !!points && points.length > 1;
  const up = (summary?.change ?? 0) >= 0;
  const baseline = view === 'chart' && range === '1D' ? quote?.previous ?? null : fellBack ? quote?.previous ?? null : null;
  const c = hover?.candle;
  // A stock not on Base is priced from its xStock's market, not a Chainlink NAV.
  const navless = isMint(detail.stock.address);
  const caption = liveOk ? t('stock.chart.captionLive') : view === 'live' ? t('stock.chart.captionNavDay') : t(RANGES.find((r) => r.id === range)!.caption);

  return (
    <section className="tm-card tm-chartcard">
      <div className="tm-chart-head">
        {!onSolana && <div className="tm-seg" role="tablist" aria-label={t('stock.chart.source')}>
          <button role="tab" aria-selected={view === 'chart'} className={view === 'chart' ? 'on' : ''} onClick={() => { setPicked(true); setView('chart'); }}>{t('stock.chart.chart')}</button>
          <button role="tab" aria-selected={view === 'live'} className={view === 'live' ? 'on' : ''} disabled={!tradable} title={tradable ? t('stock.chart.liveTitle') : t('stock.chart.noPool')} onClick={() => { setPicked(true); setView('live'); }}>
            <i className={`tm-livedot ${tradable ? '' : 'off'}`} />{t('stock.chart.live')}
          </button>
        </div>}
        {view === 'chart' && (
          <div className="tm-ranges" role="group" aria-label={t('stock.chart.range')}>
            {RANGES.map((r) => (
              <button key={r.id} className={r.id === range ? 'on' : ''} disabled={r.id !== '1D' && !hasChart} onClick={() => setRange(r.id)}>{t(r.label)}</button>
            ))}
          </div>
        )}
        <div className="grow" />
        <div className="tm-seg sm" role="group" aria-label={t('stock.chart.type')}>
          <button className={type === 'area' ? 'on' : ''} onClick={() => pickType('area')} aria-label={t('stock.chart.lineChart')} title={t('stock.chart.line')}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M3 17l5-6 4 3 5-7 4 4" /></svg>
          </button>
          <button className={type === 'candles' ? 'on' : ''} onClick={() => pickType('candles')} aria-label={t('stock.chart.candles')} title={t('stock.chart.candles')}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"><path d="M7 4v3M7 15v5M17 3v5M17 15v4" /><rect x="5" y="7" width="4" height="8" rx="1" /><rect x="15" y="8" width="4" height="7" rx="1" /></svg>
          </button>
        </div>
        <button className="tm-icon" onClick={() => setTall((t) => !t)} aria-label={tall ? t('stock.chart.shrinkChart') : t('stock.chart.expandChart')} title={tall ? t('stock.chart.shrink') : t('stock.chart.expand')}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
            {tall ? <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /> : <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />}
          </svg>
        </button>
      </div>

      <div className="tm-ohlc num">
        <span className="tm-ohlc-cap">{hover ? marketTime(c ? c.t1 : hover.t, locale) : caption}</span>
        {c ? (
          <>
            <span>{t('stock.chart.o')} <b>{price(c.o)}</b></span><span>{t('stock.chart.h')} <b>{price(c.h)}</b></span><span>{t('stock.chart.l')} <b>{price(c.l)}</b></span><span>{t('stock.chart.c')} <b>{price(c.c)}</b></span>
            <span className={tone(c.c - c.o)}>{signedUsd(c.c - c.o)} ({signedPct(((c.c - c.o) / c.o) * 100)})</span>
          </>
        ) : hover && points ? (
          <>
            <span>{t('stock.chart.price')} <b>{price(hover.v)}</b></span>
            <span className={tone(hover.v - points[0]!.v)}>{signedUsd(hover.v - points[0]!.v)} ({signedPct(((hover.v - points[0]!.v) / points[0]!.v) * 100)})</span>
          </>
        ) : summary ? (
          <>
            <span>{t('stock.chart.o')} <b>{price(summary.open)}</b></span><span>{t('stock.chart.h')} <b>{price(summary.high)}</b></span><span>{t('stock.chart.l')} <b>{price(summary.low)}</b></span>
            <span>{t('stock.chart.c')} <b>{price(hasPoints ? points!.at(-1)!.v : null)}</b></span>
            <span className={tone(summary.change)}>{signedUsd(summary.change)} ({signedPct(summary.changePct)})</span>
          </>
        ) : (
          <span className="mute">—</span>
        )}
      </div>

      <div className="tm-chart-body">
        {loading ? (
          <div className="skel" style={{ height: tall ? 560 : 340 }} />
        ) : hasPoints ? (
          <PriceChart key={`${view}-${range}`} points={points!} type={type} up={up} baseline={baseline} height={tall ? 560 : 340} onHover={onHover} />
        ) : (
          <div className="tm-empty" style={{ height: tall ? 560 : 340 }}>
            {hasChart || tradable ? t('stock.chart.noHistory') : t('stock.chart.noFeed')}
          </div>
        )}
      </div>

      <div className="tm-chart-foot">
        <div className="tm-meters">
          <RangeMeter label={t('stock.chart.dayRange')} range={quote?.day} now={quote?.nav ?? null} />
          <RangeMeter label={t('stock.chart.sinceListing')} range={quote?.sinceListing} now={quote?.nav ?? null} />
        </div>
        <div className="tm-source">
          {liveOk
            ? t('stock.chart.sourceLive', { venue: live.dex ? venueName(live.dex) : 'Base' })
            : fellBack
              ? t('stock.chart.sourceFallback')
              : navless
                ? t('stock.chart.sourceMarket')
                : (chartSourceText(view === 'chart' && range !== '1D' ? { ...detail.chart, source: other.data?.source ?? detail.chart.source } : detail.chart, t, detail.token?.multiplier) ?? t('stock.chart.sourceNav'))}
          {quote?.updatedAt && !navless && ` ${t(usMarketOpen() ? 'stock.chart.navAsOfOpen' : 'stock.chart.navAsOfClosed', { time: marketTime(Date.parse(quote.updatedAt), locale) })}`}
        </div>
      </div>
    </section>
  );
}
