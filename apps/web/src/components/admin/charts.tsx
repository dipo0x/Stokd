'use client';

/**
 * The admin dashboard's charts, drawn as plain SVG in the site's own colours (no chart library): an area / line chart
 * and a bar chart over days with a hover readout, a donut, and horizontal bars. They size to their container and
 * follow the light and dark themes through the CSS variables.
 */
import { useId, useMemo, useRef, useState, type ReactNode } from 'react';

export type Point = { label: string; value: number };
export type Stack = { label: string; values: number[] };

const W = 1000;

/** Three round numbers for the y axis, from 0 to just above the top value. */
function ticks(max: number): number[] {
  if (max <= 0) return [0, 1];
  const raw = max / 3;
  const mag = 10 ** Math.floor(Math.log10(raw));
  // Never below 1: counts and dollars don't need half steps on the axis.
  const step = Math.max(1, [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw);
  return [0, step, step * 2, step * 3];
}

const dayLabel = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

function useHover(n: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [i, setI] = useState<number | null>(null);
  const move = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const f = Math.min(0.9999, Math.max(0, (e.clientX - r.left) / r.width));
    setI(Math.floor(f * n));
  };
  return { ref, i, move, leave: () => setI(null) };
}

function Axis({ tk, format }: { tk: number[]; format: (v: number) => string }) {
  const top = tk.at(-1) || 1;
  return (
    <div className="ch-axis" aria-hidden>
      {tk.map((t) => (
        <span key={t} style={{ bottom: `${(t / top) * 100}%` }}>
          {format(t)}
        </span>
      ))}
    </div>
  );
}

function XLabels({ labels }: { labels: string[] }) {
  if (!labels.length) return null;
  const pick = [0, Math.floor(labels.length / 2), labels.length - 1];
  return (
    <div className="ch-x" aria-hidden>
      {pick.map((k, j) => (
        <span key={j} style={{ left: `${((k + 0.5) / labels.length) * 100}%` }}>
          {dayLabel(labels[k]!)}
        </span>
      ))}
    </div>
  );
}

/** A filled line over days. `format` writes the values (axis and readout). */
export function AreaChart({ points, format, height = 220, color = 'var(--sage)' }: { points: Point[]; format: (v: number) => string; height?: number; color?: string }) {
  const H = height;
  const hover = useHover(points.length);
  const tk = ticks(Math.max(0, ...points.map((p) => p.value)));
  const top = tk.at(-1)!;
  const { line, area, xs } = useMemo(() => {
    const n = points.length;
    const xs = points.map((_, k) => ((k + 0.5) / n) * W);
    const y = (v: number) => H - (v / (top || 1)) * (H - 6) - 1;
    const line = points.map((p, k) => `${k ? 'L' : 'M'}${xs[k]!.toFixed(1)},${y(p.value).toFixed(1)}`).join('');
    return { line, area: n ? `${line}L${xs[n - 1]},${H}L${xs[0]},${H}Z` : '', xs };
  }, [points, H, top]);
  const hp = hover.i != null ? points[hover.i] : null;
  const gid = `g${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <div className="ch">
      <Axis tk={tk} format={format} />
      <div className="ch-plot" ref={hover.ref} onPointerMove={hover.move} onPointerLeave={hover.leave} style={{ height: H }}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Chart">
          <defs>
            <linearGradient id={gid} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor={color} stopOpacity="0.28" />
              <stop offset="1" stopColor={color} stopOpacity="0" />
            </linearGradient>
          </defs>
          {[1, 2, 3].map((k) => (
            <line key={k} x1="0" x2={W} y1={H - (k / 3) * (H - 6) - 1} y2={H - (k / 3) * (H - 6) - 1} className="ch-grid" vectorEffect="non-scaling-stroke" />
          ))}
          <path d={area} fill={`url(#${gid})`} className="ch-area" />
          <path d={line} fill="none" stroke={color} strokeWidth="2.2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" className="ch-line" />
          {hp && hover.i != null && <line x1={xs[hover.i]} x2={xs[hover.i]} y1="0" y2={H} className="ch-cursor" vectorEffect="non-scaling-stroke" />}
        </svg>
        {hp && hover.i != null && (
          <>
            <span className="ch-dot" style={{ left: `${(xs[hover.i]! / W) * 100}%`, top: H - (hp.value / (top || 1)) * (H - 6) - 1, background: color }} />
            <Tip x={xs[hover.i]! / W}>
              <b>{format(hp.value)}</b>
              <span>{dayLabel(hp.label)}</span>
            </Tip>
          </>
        )}
      </div>
      <XLabels labels={points.map((p) => p.label)} />
    </div>
  );
}

/** Bars over days, stacked when there is more than one series. */
export function BarChart({ stacks, series, format, height = 220 }: { stacks: Stack[]; series: { name: string; color: string }[]; format: (v: number) => string; height?: number }) {
  const H = height;
  const hover = useHover(stacks.length);
  const tk = ticks(Math.max(0, ...stacks.map((s) => s.values.reduce((a, b) => a + b, 0))));
  const top = tk.at(-1)!;
  const n = stacks.length;
  const bw = W / Math.max(1, n);
  const gap = Math.min(bw * 0.28, 6);
  const hs = hover.i != null ? stacks[hover.i] : null;
  return (
    <div className="ch">
      <Axis tk={tk} format={format} />
      <div className="ch-plot" ref={hover.ref} onPointerMove={hover.move} onPointerLeave={hover.leave} style={{ height: H }}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Chart">
          {[1, 2, 3].map((k) => (
            <line key={k} x1="0" x2={W} y1={H - (k / 3) * (H - 6) - 1} y2={H - (k / 3) * (H - 6) - 1} className="ch-grid" vectorEffect="non-scaling-stroke" />
          ))}
          {stacks.map((s, k) => {
            let y = H;
            return (
              <g key={k} opacity={hover.i == null || hover.i === k ? 1 : 0.45} className="ch-bar" style={{ animationDelay: `${Math.min(k * 6, 500)}ms` }}>
                {s.values.map((v, j) => {
                  const h = (v / (top || 1)) * (H - 6);
                  y -= h;
                  return v > 0 ? <rect key={j} x={k * bw + gap / 2} y={y} width={Math.max(1, bw - gap)} height={h} rx={Math.min(3, (bw - gap) / 3)} fill={series[j]!.color} /> : null;
                })}
              </g>
            );
          })}
        </svg>
        {hs && hover.i != null && (
          <Tip x={(hover.i + 0.5) / n}>
            <span>{dayLabel(hs.label)}</span>
            {series.map((se, j) => (
              <span key={se.name} className="ch-tip-row">
                <i style={{ background: se.color }} />
                {se.name} <b>{format(hs.values[j] ?? 0)}</b>
              </span>
            ))}
          </Tip>
        )}
      </div>
      <XLabels labels={stacks.map((s) => s.label)} />
      {series.length > 1 && (
        <div className="ch-legend">
          {series.map((se) => (
            <span key={se.name}>
              <i style={{ background: se.color }} />
              {se.name}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function Tip({ x, children }: { x: number; children: ReactNode }) {
  return (
    <div className="ch-tip" style={{ left: `${x * 100}%`, transform: `translateX(${x > 0.8 ? '-100%' : x < 0.2 ? '0' : '-50%'})` }}>
      {children}
    </div>
  );
}

export const PALETTE = ['var(--sage)', 'var(--sky)', 'var(--amber)', 'var(--violet)', 'var(--down)', 'var(--mint)', 'var(--gold-soft)', 'var(--mute)'];

/** A ring of shares with the total in the middle and a legend. */
export function Donut({ parts, center, sub }: { parts: { label: string; value: number }[]; center: ReactNode; sub: string }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  const R = 42;
  const C = 2 * Math.PI * R;
  let at = 0;
  return (
    <div className="donut">
      <div className="donut-ring">
        <svg viewBox="0 0 100 100" role="img" aria-label={sub}>
          <circle cx="50" cy="50" r={R} className="donut-track" />
          {total > 0 &&
            parts.map((p, k) => {
              const len = (p.value / total) * C;
              const el = (
                <circle key={p.label} cx="50" cy="50" r={R} fill="none" stroke={PALETTE[k % PALETTE.length]} strokeWidth="11"
                  strokeDasharray={`${Math.max(0, len - (parts.length > 1 ? 1.2 : 0))} ${C}`} strokeDashoffset={-at} transform="rotate(-90 50 50)" className="donut-seg">
                  <title>{`${p.label}: ${p.value}`}</title>
                </circle>
              );
              at += len;
              return el;
            })}
        </svg>
        <div className="donut-mid">
          <b>{center}</b>
          <span>{sub}</span>
        </div>
      </div>
      <ul className="donut-legend">
        {parts.map((p, k) => (
          <li key={p.label}>
            <i style={{ background: PALETTE[k % PALETTE.length] }} />
            <span>{p.label}</span>
            <b>{p.value.toLocaleString()}</b>
            <em>{total ? Math.round((p.value / total) * 100) : 0}%</em>
          </li>
        ))}
        {parts.length === 0 && <li className="muted">No data yet</li>}
      </ul>
    </div>
  );
}

/** Ranked horizontal bars. */
export function HBars({ items, format = (v) => v.toLocaleString() }: { items: { label: ReactNode; value: number; key: string }[]; format?: (v: number) => string }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className="hbars">
      {items.map((it, k) => (
        <li key={it.key}>
          <span className="hb-label">{it.label}</span>
          <span className="hb-track">
            <i style={{ width: `${(it.value / max) * 100}%`, animationDelay: `${k * 40}ms` }} />
          </span>
          <b>{format(it.value)}</b>
        </li>
      ))}
      {items.length === 0 && <li className="muted">No data yet</li>}
    </ul>
  );
}

/** Steps people drop out of, each against the first. */
export function Funnel({ steps }: { steps: { label: string; value: number }[] }) {
  const first = Math.max(1, steps[0]?.value ?? 1);
  return (
    <ol className="funnel">
      {steps.map((s, k) => {
        const prev = k ? steps[k - 1]!.value : s.value;
        return (
          <li key={s.label}>
            <div className="fn-head">
              <span>{s.label}</span>
              <b>{s.value.toLocaleString()}</b>
            </div>
            <div className="fn-bar">
              <i style={{ width: `${(s.value / first) * 100}%`, animationDelay: `${k * 70}ms` }} />
            </div>
            <em>{k === 0 ? '100%' : `${Math.round((s.value / first) * 100)}% of sign-ups · ${prev ? Math.round((s.value / prev) * 100) : 0}% of step before`}</em>
          </li>
        );
      })}
    </ol>
  );
}
