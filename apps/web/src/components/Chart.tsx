'use client';

import { useMemo, useRef, useState } from 'react';
import type { ChartPoint } from '@/lib/api';
import { usd } from '@/lib/format';
import { useI18n } from '@/lib/i18n';

/** Hover to scrub. Reports the hovered point so the page header can follow the cursor. */
export function Chart({ points, up, onScrub, height = 300 }: { points: ChartPoint[]; up: boolean; onScrub?: (p: ChartPoint | null) => void; height?: number }) {
  const ref = useRef<SVGSVGElement>(null);
  const { locale } = useI18n();
  const [i, setI] = useState<number | null>(null);
  const W = 1000, H = height, PAD = 8;
  const { path, area, x, y } = useMemo(() => {
    const lo = Math.min(...points.map((p) => p.v)), hi = Math.max(...points.map((p) => p.v));
    const t0 = points[0]!.t, t1 = points.at(-1)!.t;
    const x = (t: number) => ((t - t0) / (t1 - t0 || 1)) * W;
    const y = (v: number) => PAD + (1 - (v - lo) / (hi - lo || 1)) * (H - PAD * 2);
    const path = points.map((p, k) => `${k ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
    return { path, area: `${path}L${W},${H}L0,${H}Z`, x, y };
  }, [points, H]);
  const color = up ? 'var(--up)' : 'var(--down)';
  const hp = i != null ? points[i] : null;

  function move(e: React.PointerEvent) {
    const r = ref.current!.getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const t = points[0]!.t + f * (points.at(-1)!.t - points[0]!.t);
    let lo = 0, hi = points.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (points[m]!.t < t) lo = m + 1; else hi = m; }
    setI(lo);
    onScrub?.(points[lo]!);
  }
  return (
    <div className="chartwrap">
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ width: '100%', height, display: 'block', touchAction: 'none' }}
        onPointerMove={move} onPointerLeave={() => { setI(null); onScrub?.(null); }}>
        <defs>
          <linearGradient id="fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={up ? '#2f8f57' : '#c2453b'} stopOpacity="0.22" />
            <stop offset="1" stopColor={up ? '#2f8f57' : '#c2453b'} stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={area} fill="url(#fill)" />
        <path d={path} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        {hp && <line x1={x(hp.t)} x2={x(hp.t)} y1="0" y2={H} stroke="var(--mute)" strokeWidth="1" vectorEffect="non-scaling-stroke" strokeDasharray="3 4" />}
        {hp && <circle cx={x(hp.t)} cy={y(hp.v)} r="5" fill={color} vectorEffect="non-scaling-stroke" />}
      </svg>
      {hp && (
        <div style={{ position: 'absolute', top: 0, left: `${(x(hp.t) / W) * 100}%`, transform: 'translateX(-50%)', pointerEvents: 'none', fontSize: 12, fontWeight: 700, background: 'var(--card2)', padding: '4px 8px', borderRadius: 8, whiteSpace: 'nowrap' }}>
          {usd(hp.v)} · {new Date(hp.t < 1e12 ? hp.t * 1000 : hp.t).toLocaleString(locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
        </div>
      )}
    </div>
  );
}
