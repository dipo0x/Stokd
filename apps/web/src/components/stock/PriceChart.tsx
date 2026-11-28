'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ChartPoint } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { marketTime, ms, price } from './fmt';

export type ChartType = 'area' | 'candles';
export type Candle = { i: number; t0: number; t1: number; o: number; h: number; l: number; c: number };
export type Hover = { t: number; v: number; candle: Candle | null } | null;

type Props = {
  points: ChartPoint[];
  type: ChartType;
  up: boolean;
  /** A dashed reference line, e.g. the previous close on the day chart. */
  baseline?: number | null;
  height?: number;
  onHover?: (h: Hover) => void;
};

const PAD_R = 64;
const PAD_B = 24;
const PAD_T = 14;

function niceStep(raw: number) {
  const p = 10 ** Math.floor(Math.log10(raw));
  const f = raw / p;
  return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p;
}

function axisTime(t: number, span: number, locale: string) {
  const d = new Date(ms(t));
  if (span < 2 * 86_400) return d.toLocaleTimeString(locale, { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });
  if (span < 120 * 86_400) return d.toLocaleDateString(locale, { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric' });
  return d.toLocaleDateString(locale, { timeZone: 'America/New_York', month: 'short', year: 'numeric' });
}

/** Builds candles from consecutive readings. Each candle opens where the previous one closed. */
export function buildCandles(points: ChartPoint[], target: number): Candle[] {
  const n = points.length;
  const bucket = Math.max(1, Math.ceil(n / Math.max(1, target)));
  const out: Candle[] = [];
  for (let s = 0; s < n; s += bucket) {
    const slice = points.slice(Math.max(0, s - 1), Math.min(s + bucket, n));
    const vals = slice.map((p) => p.v);
    out.push({ i: s + (Math.min(s + bucket, n) - 1 - s) / 2, t0: points[s]!.t, t1: points[Math.min(s + bucket, n) - 1]!.t, o: vals[0]!, h: Math.max(...vals), l: Math.min(...vals), c: vals.at(-1)! });
  }
  return out;
}

/**
 * Price chart drawn to the pixel: area or candles, a price axis on the right, time along the bottom,
 * and a crosshair that reports the hovered reading. Readings are spaced evenly, so closed-market gaps
 * do not stretch the line flat.
 */
export function PriceChart({ points, type, up, baseline, height = 340, onHover }: Props) {
  const { t, locale } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(0);
  const [hi, setHi] = useState<number | null>(null);
  const gid = useId().replace(/:/g, '');

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const H = height;
  const plotW = Math.max(10, W - PAD_R);
  const plotH = H - PAD_T - PAD_B;
  const n = points.length;
  const span = n > 1 ? ms(points[n - 1]!.t) / 1000 - ms(points[0]!.t) / 1000 : 0;

  const g = useMemo(() => {
    const candles = type === 'candles' ? buildCandles(points, Math.floor(plotW / 11)) : null;
    const per = candles ? n / candles.length : 1;
    const cw = candles ? Math.max(2, Math.min(14, (plotW / Math.max(candles.length, 1)) * 0.62)) : 0;
    const inset = candles ? cw / 2 + 3 : 1;
    const vals = points.map((p) => p.v);
    let lo = Math.min(...vals);
    let hiV = Math.max(...vals);
    if (baseline != null && baseline > lo - (hiV - lo) && baseline < hiV + (hiV - lo)) {
      lo = Math.min(lo, baseline);
      hiV = Math.max(hiV, baseline);
    }
    const padV = (hiV - lo || Math.abs(hiV) * 0.01 || 1) * 0.08;
    lo -= padV;
    hiV += padV;
    const x = (i: number) => (n <= 1 ? plotW / 2 : inset + (i / (n - 1)) * (plotW - inset * 2));
    const y = (v: number) => PAD_T + (1 - (v - lo) / (hiV - lo || 1)) * plotH;
    const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
    const area = `${line}L${x(n - 1).toFixed(1)},${PAD_T + plotH}L${x(0).toFixed(1)},${PAD_T + plotH}Z`;
    const step = niceStep((hiV - lo) / 4);
    const ticks: number[] = [];
    for (let v = Math.ceil(lo / step) * step; v <= hiV; v += step) ticks.push(v);
    const timeTicks = n > 1 ? Array.from({ length: Math.min(5, n) }, (_, k) => Math.round((k / Math.max(1, Math.min(5, n) - 1)) * (n - 1))) : [0];
    return { candles, per, cw, x, y, line, area, ticks, timeTicks };
  }, [points, type, plotW, plotH, baseline, n]);

  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - r.left;
    if (px > plotW) return leave();
    let i = 0;
    let best = Infinity;
    // Readings are evenly spaced, so the nearest one is a division away.
    const guess = Math.round(((px - g.x(0)) / Math.max(1, g.x(n - 1) - g.x(0))) * (n - 1));
    for (const k of [guess - 1, guess, guess + 1]) {
      if (k < 0 || k >= n) continue;
      const d = Math.abs(g.x(k) - px);
      if (d < best) { best = d; i = k; }
    }
    setHi(i);
    const candle = g.candles ? g.candles.reduce((a, c) => (Math.abs(c.i - i) < Math.abs(a.i - i) ? c : a), g.candles[0]!) : null;
    onHover?.({ t: points[i]!.t, v: points[i]!.v, candle });
  };
  const leave = () => {
    setHi(null);
    onHover?.(null);
  };

  const color = up ? 'var(--up)' : 'var(--down)';
  const last = points[n - 1];
  const hp = hi != null ? points[hi] : null;
  const hx = hi != null ? g.x(hi) : 0;

  return (
    <div ref={box} className="tm-chart" style={{ height: H }}>
      {W > 0 && (
        <svg width={W} height={H} onPointerMove={move} onPointerLeave={leave} role="img" aria-label={t('stock.chart.ariaChart')}>
          <defs>
            <linearGradient id={`f${gid}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" style={{ stopColor: color, stopOpacity: 0.2 }} />
              <stop offset="1" style={{ stopColor: color, stopOpacity: 0 }} />
            </linearGradient>
          </defs>

          {g.ticks.map((v) => (
            <g key={v}>
              <line x1={0} x2={plotW} y1={g.y(v)} y2={g.y(v)} className="tm-gridline" />
              <text x={plotW + 10} y={g.y(v) + 4} className="tm-axis">{price(v)}</text>
            </g>
          ))}
          {g.timeTicks.map((i, k) => (
            <text key={`${i}-${k}`} x={g.x(i)} y={H - 6} className="tm-axis" textAnchor={k === 0 ? 'start' : k === g.timeTicks.length - 1 ? 'end' : 'middle'}>
              {axisTime(points[i]!.t, span, locale)}
            </text>
          ))}

          {baseline != null && (
            <g>
              <line x1={0} x2={plotW} y1={g.y(baseline)} y2={g.y(baseline)} className="tm-base" />
              <text x={4} y={g.y(baseline) - 5} className="tm-axis">{t('stock.chart.prevClose', { price: price(baseline) })}</text>
            </g>
          )}

          {g.candles ? (
            g.candles.map((c, k) => {
              const cx = g.x(c.i);
              const rising = c.c >= c.o;
              const top = g.y(Math.max(c.o, c.c));
              const bh = Math.max(1, Math.abs(g.y(c.o) - g.y(c.c)));
              return (
                <g key={k} className={rising ? 'tm-candle up' : 'tm-candle down'}>
                  <line x1={cx} x2={cx} y1={g.y(c.h)} y2={g.y(c.l)} />
                  <rect x={cx - g.cw / 2} y={top} width={g.cw} height={bh} rx={1.5} />
                </g>
              );
            })
          ) : (
            <g className="tm-draw" key={`${n}-${points[0]?.t}`}>
              <path d={g.area} fill={`url(#f${gid})`} />
              <path d={g.line} fill="none" stroke={color} strokeWidth={1.8} strokeLinejoin="round" strokeLinecap="round" />
            </g>
          )}

          {last && (
            <g>
              <line x1={0} x2={plotW} y1={g.y(last.v)} y2={g.y(last.v)} className="tm-lastline" style={{ stroke: color }} />
              <rect x={plotW + 2} y={g.y(last.v) - 10} width={PAD_R - 4} height={20} rx={5} style={{ fill: color }} />
              <text x={plotW + 2 + (PAD_R - 4) / 2} y={g.y(last.v) + 4} textAnchor="middle" className="tm-lasttag">{price(last.v)}</text>
            </g>
          )}

          {hp && (
            <g pointerEvents="none">
              <line x1={hx} x2={hx} y1={PAD_T} y2={PAD_T + plotH} className="tm-cross" />
              <line x1={0} x2={plotW} y1={g.y(hp.v)} y2={g.y(hp.v)} className="tm-cross" />
              {!g.candles && <circle cx={hx} cy={g.y(hp.v)} r={4.5} style={{ fill: color }} className="tm-dot" />}
              <rect x={plotW + 2} y={g.y(hp.v) - 10} width={PAD_R - 4} height={20} rx={5} className="tm-tag" />
              <text x={plotW + 2 + (PAD_R - 4) / 2} y={g.y(hp.v) + 4} textAnchor="middle" className="tm-tagtext">{price(hp.v)}</text>
              <TimeTag x={hx} y={PAD_T + plotH + 2} max={plotW} label={marketTime(hp.t, locale)} />
            </g>
          )}
        </svg>
      )}
    </div>
  );
}

function TimeTag({ x, y, max, label }: { x: number; y: number; max: number; label: string }) {
  const w = label.length * 6.4 + 16;
  const left = Math.min(Math.max(0, x - w / 2), max - w);
  return (
    <g>
      <rect x={left} y={y} width={w} height={19} rx={5} className="tm-tag" />
      <text x={left + w / 2} y={y + 13} textAnchor="middle" className="tm-tagtext">{label}</text>
    </g>
  );
}
