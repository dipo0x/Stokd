import Link from 'next/link';
import type { Stock } from '@/lib/api';
import { pct } from '@/lib/format';

export function Logo({ icon, symbol }: { icon?: string | null; symbol?: string | null }) {
  return <div className="logo">{icon ? <img src={icon} alt="" /> : (symbol ?? '?').slice(0, 3)}</div>;
}
export function Change({ value }: { value: number | null | undefined }) {
  return <span className={`num ${value == null ? 'mute' : value >= 0 ? 'up' : 'down'}`}>{pct(value)}</span>;
}
export const Skel = ({ h = 80 }: { h?: number }) => <div className="skel" style={{ height: h }} />;
export function Stat({ k, v, sub }: { k: string; v: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="card stat">
      <div className="k">{k}</div>
      <div className="v num">{v}</div>
      {sub && <div className="s">{sub}</div>}
    </div>
  );
}
export function StockRow({ s }: { s: Stock }) {
  return (
    <Link className="row" href={`/stocks/${s.address}`}>
      <Logo icon={s.icon} symbol={s.symbol} />
      <div className="col">
        <div className="t">{s.symbol}</div>
        <div className="s">{s.name}</div>
      </div>
      <Spark data={s.price?.spark ?? null} up={(s.price?.change24hPct ?? 0) >= 0} />
      <div className="right" style={{ width: 92 }}>
        <div className="t num">{s.price ? `$${Number(s.price.value).toFixed(2)}` : '–'}</div>
        <div className="s"><Change value={s.price?.change24hPct} /></div>
      </div>
    </Link>
  );
}
export function Spark({ data, up }: { data: number[] | null; up: boolean }) {
  if (!data || data.length < 2) return <div style={{ width: 70 }} />;
  const lo = Math.min(...data), hi = Math.max(...data), w = 70, h = 26;
  const d = data.map((v, i) => `${i ? 'L' : 'M'}${(i / (data.length - 1)) * w},${h - ((v - lo) / (hi - lo || 1)) * h}`).join('');
  return (
    <svg width={w} height={h}>
      <path d={d} fill="none" stroke={up ? 'var(--up)' : 'var(--down)'} strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}
