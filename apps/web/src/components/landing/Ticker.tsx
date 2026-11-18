import { money, tickerOf, type LStock } from '@/lib/landing';
import { logoSrc } from '@/lib/logo';

/** The thin line of live prices under the nav. */
export function Ticker({ stocks }: { stocks: LStock[] }) {
  if (!stocks.length) return null;
  const items = stocks.slice(0, 20).map((s) => {
    const c = s.price!.change24hPct!;
    return (
      <span key={s.address} className="lp-tick">
        <i className={c >= 0 ? 'up' : 'down'} />
        <b>{tickerOf(s.symbol)}</b>
        <span>{money(Number(s.price!.value))}</span>
        <em className={c >= 0 ? 'up' : 'down'}>{c >= 0 ? '+' : ''}{c.toFixed(2)}%</em>
      </span>
    );
  });
  return (
    <div className="lp-ticker" aria-label="Live stock prices">
      <div className="lp-ticker-in">{items}{items}</div>
    </div>
  );
}

/** A looping band of real stocks as tiles: logo, name, price and 24h move. */
export function TileBand({ stocks }: { stocks: LStock[] }) {
  if (!stocks.length) return null;
  const tiles = stocks.slice(0, 14).map((s) => {
    const c = s.price!.change24hPct!;
    const t = tickerOf(s.symbol);
    return (
      <div key={s.address} className="lp-tile">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {s.icon ? <img className="lp-logo" src={logoSrc(s.icon)} alt="" /> : <span className="lp-logo">{t[0]}</span>}
        <div className="lp-tile-col">
          <b>{t}</b>
          <small>{s.name}</small>
        </div>
        <div className="lp-tile-px">
          <b>{money(Number(s.price!.value))}</b>
          <em className={c >= 0 ? 'up' : 'down'}>{c >= 0 ? '+' : ''}{c.toFixed(2)}%</em>
        </div>
      </div>
    );
  });
  return (
    <div className="lp-band" aria-label="Live stock prices">
      <div className="lp-band-in">{tiles}{tiles}</div>
    </div>
  );
}
