'use client';

import Link from 'next/link';
import type { OpenSquad } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { usdc } from '@/lib/format';
import { SIcon } from './icons';

/** Time until a squad closes, in the largest unit that fits. */
function useLeft() {
  const t = useT();
  return (iso: string) => {
    const ms = new Date(iso).getTime() - Date.now();
    if (ms <= 0) return t('stock.together.ended');
    const h = Math.floor(ms / 3.6e6);
    if (h >= 48) return t('stock.together.daysLeft', { n: Math.floor(h / 24) });
    if (h >= 1) return t('stock.together.hoursLeft', { n: h });
    return t('stock.together.minsLeft', { n: Math.max(1, Math.floor(ms / 6e4)) });
  };
}

/**
 * What only Stokd has: buy this stock with your people. Sits under the trade panel with the squads
 * filling for this stock right now, so the solo buy and the group buy are side by side.
 */
export function TogetherCard({ squads, loading, ticker, address }: { squads: OpenSquad[] | undefined; loading: boolean; ticker: string; address: string }) {
  const t = useT();
  const left = useLeft();
  const open = (squads ?? []).slice(0, 3);
  return (
    <section className="tm-card tm-together">
      <div className="tm-card-h">
        <h2>{t('stock.together.title', { symbol: ticker })}</h2>
        {squads && squads.length > 0 && <span className="tm-count num">{squads.length}</span>}
      </div>
      <p className="tm-together-sub">{t('stock.together.sub')}</p>
      {loading && <div className="tm-pad"><div className="skel" style={{ height: 64 }} /></div>}
      {open.map((s) => (
        <Link key={s.id} href={`/squads/${s.code ?? s.id}`} className="tm-tg-row">
          <div className="tm-tg-top">
            <b className="num">{t('stock.together.seat', { price: usdc(s.seatPrice, 0) })}</b>
            <span className="num">{left(s.deadline)}</span>
          </div>
          <div className="tm-seats" aria-label={t('stock.together.taken', { taken: s.seatsTaken, seats: s.seats })}>
            {Array.from({ length: Math.min(s.seats, 24) }, (_, i) => <i key={i} className={i < s.seatsTaken ? 'on' : ''} />)}
          </div>
          <div className="tm-tg-foot num">{t('stock.together.taken', { taken: s.seatsTaken, seats: s.seats })}</div>
        </Link>
      ))}
      {!loading && open.length === 0 && <div className="tm-tg-empty">{t('stock.together.empty', { symbol: ticker })}</div>}
      <a className="tm-btn ghost full tm-tg-cta" href={`stokd://squad/new?stock=${address}`} title={t('stock.together.opensApp')}>
        <SIcon name="plus" size={15} /> {t('stock.together.start')}
      </a>
    </section>
  );
}
