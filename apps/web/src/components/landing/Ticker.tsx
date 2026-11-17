import { money, tickerOf, type LStock } from '@/lib/landing';

export function Ticker({ stocks }: { stocks: LStock[] }) {
  if (!stocks.length) return null;
  const items = stocks.map((s) => {
    const c = s.price!.change24hPct!;
    return (
      <span key={s.address} className="lp-tick">
        <b>{tickerOf(s.symbol)}</b>
        <span>{money(Number(s.price!.value))}</span>
        <em className={c >= 0 ? 'up' : 'down'}>{c >= 0 ? '▲' : '▼'} {Math.abs(c).toFixed(2)}%</em>
      </span>
    );
  });
  return (
    <div className="lp-ticker" aria-label="Live stock prices">
      <div className="lp-ticker-in">{items}{items}</div>
    </div>
  );
}
