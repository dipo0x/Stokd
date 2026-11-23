import Link from 'next/link';
import { Fragment, useMemo, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChainBadge } from '@/components/ChainBadge';
import { StateTag } from '@/components/StateTag';
import { PriceSourceTag } from '@/components/stock/PriceSourceTag';
import { api, type Stock } from '@/lib/api';
import { pct } from '@/lib/format';
import { logoSrc } from '@/lib/logo';

/** A translated line whose [bracketed] words get their own style, so the sentence stays one key in every language. */
export function marked(text: string, accent: (words: string) => ReactNode) {
  return text.split(/\[([^\]]*)\]/).map((part, i) => <Fragment key={i}>{i % 2 ? accent(part) : part}</Fragment>);
}

/**
 * Ticker and logo for a squad's stock. Squads on the test network hold stand-in tokens with no symbol of their own;
 * /v1/config names them (testStocks: symbol to token address), and the stock list gives the logo.
 */
export function useStockOf() {
  const stocks = useQuery({ queryKey: ['stocks'], queryFn: api.stocks });
  const config = useQuery({ queryKey: ['config'], queryFn: api.config, staleTime: 300_000 });
  return useMemo(() => {
    const symbols = new Map<string, string>();
    const test = (config.data as { testStocks?: Record<string, string> | null } | undefined)?.testStocks ?? {};
    for (const [symbol, address] of Object.entries(test)) symbols.set(address.toLowerCase(), symbol);
    for (const s of stocks.data ?? []) symbols.set(s.address.toLowerCase(), s.symbol);
    const icons = new Map((stocks.data ?? []).map((s) => [s.symbol, s.icon]));
    return (stock: { address: string; symbol: string | null }) => {
      const symbol = stock.symbol ?? symbols.get(stock.address.toLowerCase()) ?? null;
      return { symbol, icon: symbol ? icons.get(symbol) ?? null : null };
    };
  }, [stocks.data, config.data]);
}

export function Logo({ icon, symbol }: { icon?: string | null; symbol?: string | null }) {
  return <div className="logo">{icon ? <img src={logoSrc(icon)} alt="" /> : (symbol ?? '?').slice(0, 3)}</div>;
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
        <div className="t">{s.symbol}<ChainBadge chain={s.chain} /><StateTag state={s.state} /></div>
        <div className="s">{s.name}</div>
      </div>
      <Spark data={s.price?.spark ?? null} up={(s.price?.change24hPct ?? 0) >= 0} />
      <div className="right" style={{ minWidth: 92 }}>
        <div className="t num">{s.price ? `$${Number(s.price.value).toFixed(2)}` : '–'}</div>
        <div className="s"><Change value={s.price?.change24hPct} /></div>
        <PriceSourceTag price={s.price} notIssued={s.state === 'not_issued'} style={{ display: 'block', maxWidth: 170, overflow: 'hidden', textOverflow: 'ellipsis' }} />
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
