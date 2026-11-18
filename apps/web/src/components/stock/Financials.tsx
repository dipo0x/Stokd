'use client';

import { useState } from 'react';
import type { StockDetail } from '@/lib/api';
import { useI18n, useT, type Key } from '@/lib/i18n';
import { bigNumber, bigUsd, longDate, pctOf, quarterLabel, signedPct, tone, usd } from './fmt';
import { SIcon } from './icons';
import { safeHref } from '@/lib/safeUrl';

type Metric = 'revenue' | 'netIncome' | 'eps';
const METRICS: { id: Metric; label: Key }[] = [
  { id: 'revenue', label: 'stock.fin.revenue' },
  { id: 'netIncome', label: 'stock.fin.netIncome' },
  { id: 'eps', label: 'stock.fin.eps' },
];

/** One bar per fiscal quarter, value on top. Losses hang below the zero line in red. */
function QuarterBars({ data, format, metric }: { data: { end: string; value: number | null }[]; format: (v: number) => string; metric: Metric }) {
  const t = useT();
  const vals = data.map((d) => d.value ?? 0);
  const max = Math.max(...vals, 0);
  const lo = Math.min(...vals, 0);
  const span = max - lo || 1;
  const H = 150;
  const zero = (max / span) * H;
  return (
    <div className="tm-qbars" data-metric={metric}>
      <div className="tm-qplot" style={{ height: H + 36 }}>
        <div className="tm-qzero" style={{ top: zero + 18 }} />
        {data.map((d, i) => {
          const v = d.value;
          const h = v == null ? 0 : Math.max(3, (Math.abs(v) / span) * H);
          const neg = v != null && v < 0;
          const latest = i === data.length - 1;
          return (
            <div key={d.end} className={`tm-qcol ${latest ? 'on' : ''}`} title={`${quarterLabel(d.end, t)} · ${v == null ? '—' : format(v)}`}>
              <div className="tm-qpos" style={{ height: zero + 18 }}>
                {v != null && !neg && <span className="tm-qval num">{format(v)}</span>}
                {v != null && !neg && <i className="tm-qbar" style={{ height: h }} />}
                {v == null && <span className="tm-qval">—</span>}
              </div>
              {neg && (
                <div className="tm-qneg">
                  <i className="tm-qbar neg" style={{ height: h }} />
                  <span className="tm-qval num down">{format(v!)}</span>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="tm-qlabels">
        {data.map((d, i) => <span key={d.end} className={i === data.length - 1 ? 'on' : ''}>{quarterLabel(d.end, t)}</span>)}
      </div>
    </div>
  );
}

function Row({ k, v, cls }: { k: string; v: string; cls?: string }) {
  return <div className="tm-kvrow"><dt>{k}</dt><dd className={`num ${cls ?? ''}`}>{v}</dd></div>;
}

const withMargin = (v: number | null, rev: number | null) => {
  const m = pctOf(v, rev);
  return `${bigUsd(v)}${m != null ? `  ·  ${m.toFixed(1)}%` : ''}`;
};

export function Financials({ detail }: { detail: StockDetail }) {
  const { t, locale } = useI18n();
  const [metric, setMetric] = useState<Metric>('revenue');
  const f = detail.fundamentals;
  if (!f || f.quarters.length === 0) return <div className="tm-empty sm">{t('stock.fin.empty')}</div>;
  const data = f.quarters.map((q) => ({ end: q.end, value: q[metric] }));
  const format = metric === 'eps' ? (v: number) => `$${v.toFixed(2)}` : (v: number) => bigUsd(v).replace(/\.\d+(?=[TBMK])/, '');

  return (
    <div className="tm-pad tm-fin">
      <div className="tm-fin-top">
        <div className="tm-seg sm">
          {METRICS.map((m) => <button key={m.id} className={metric === m.id ? 'on' : ''} onClick={() => setMetric(m.id)}>{t(m.label)}</button>)}
        </div>
        <span className="tm-fine">{t('stock.fin.quarterly')}</span>
      </div>
      <QuarterBars data={data} format={format} metric={metric} />

      <div className="tm-growth">
        <div><span>{t('stock.fin.revenueYoy')}</span><b className={`num ${tone(f.growth.revenue)}`}>{signedPct(f.growth.revenue, 1)}</b></div>
        <div><span>{t('stock.fin.netIncomeYoy')}</span><b className={`num ${tone(f.growth.netIncome)}`}>{signedPct(f.growth.netIncome, 1)}</b></div>
        <div><span>{t('stock.fin.sharesOutstanding')}</span><b className="num">{bigNumber(f.sharesOutstanding?.value)}</b>{f.sharesOutstanding && <em>{t('stock.fin.asOf', { date: longDate(f.sharesOutstanding.asOf, locale) })}</em>}</div>
      </div>

      <div className="tm-fin-cols">
        <div>
          <h3>{t('stock.fin.ttm')}</h3>
          <dl className="tm-kvlist">
            <Row k={t('stock.fin.revenue')} v={bigUsd(f.ttm.revenue)} />
            <Row k={t('stock.fin.grossProfit')} v={withMargin(f.ttm.grossProfit, f.ttm.revenue)} />
            <Row k={t('stock.fin.operatingIncome')} v={withMargin(f.ttm.operatingIncome, f.ttm.revenue)} />
            <Row k={t('stock.fin.netIncome')} v={withMargin(f.ttm.netIncome, f.ttm.revenue)} cls={tone(f.ttm.netIncome)} />
            <Row k={t('stock.fin.rnd')} v={bigUsd(f.ttm.researchAndDevelopment)} />
            <Row k={t('stock.fin.dilutedEps')} v={usd(f.ttm.eps)} />
            <Row k={t('stock.fin.dividends')} v={usd(f.ttm.dividendsPerShare)} />
          </dl>
        </div>
        <div>
          <h3>{f.balance ? t('stock.fin.balanceSheetAsOf', { date: longDate(f.balance.asOf, locale) }) : t('stock.fin.balanceSheet')}</h3>
          {f.balance ? (
            <dl className="tm-kvlist">
              <Row k={t('stock.fin.cash')} v={bigUsd(f.balance.cash)} />
              <Row k={t('stock.fin.assets')} v={bigUsd(f.balance.assets)} />
              <Row k={t('stock.fin.liabilities')} v={bigUsd(f.balance.liabilities)} />
              <Row k={t('stock.fin.equity')} v={bigUsd(f.balance.equity)} />
            </dl>
          ) : (
            <div className="tm-fine">{t('stock.fin.noBalance')}</div>
          )}
        </div>
      </div>
      <div className="tm-fine">
        {t('stock.fin.source', { source: f.source })}
        {safeHref(detail.sources.financials) && <> · <a className="tm-hl" href={safeHref(detail.sources.financials)} target="_blank" rel="noreferrer">{t('stock.fin.secFilings')} <SIcon name="external" size={11} /></a></>}
      </div>
    </div>
  );
}
