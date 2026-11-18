import { useId } from 'react';

/** A small trend line with a soft fill. Theme colours only. */
export function Sparkline({ data, up, w = 64, h = 22, fill = false }: { data: number[] | null | undefined; up: boolean; w?: number; h?: number; fill?: boolean }) {
  const id = useId().replace(/:/g, '');
  if (!data || data.length < 2) return <span className="tm-spark-empty" style={{ width: w, height: h }} />;
  const lo = Math.min(...data);
  const hi = Math.max(...data);
  const pts = data.map((v, i) => [(i / (data.length - 1)) * w, 1.5 + (1 - (v - lo) / (hi - lo || 1)) * (h - 3)] as const);
  const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('');
  const color = up ? 'var(--up)' : 'var(--down)';
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="tm-spark" aria-hidden="true">
      {fill && (
        <>
          <defs>
            <linearGradient id={`s${id}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" style={{ stopColor: color, stopOpacity: 0.22 }} />
              <stop offset="1" style={{ stopColor: color, stopOpacity: 0 }} />
            </linearGradient>
          </defs>
          <path d={`${d}L${w},${h}L0,${h}Z`} fill={`url(#s${id})`} />
        </>
      )}
      <path d={d} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
