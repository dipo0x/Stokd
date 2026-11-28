'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Logo, Skel, useStockOf } from '@/components/ui';
import { api } from '@/lib/api';
import { timeLeft, usdc } from '@/lib/format';
import { useT } from '@/lib/i18n';

export default function Squads() {
  const t = useT();
  const stockOf = useStockOf();
  const squads = useQuery({ queryKey: ['squads', 'open', 50], queryFn: () => api.squads() });
  return (
    <>
      <div className="head"><div><h1>{t('squads.title')}</h1><div className="sub">{t('squads.sub')}</div></div></div>
      <div className="card flat">
        {squads.isLoading && <div style={{ padding: 18 }}><Skel h={200} /></div>}
        {squads.data?.length === 0 && <div className="empty">{t('squads.empty')}</div>}
        {squads.data?.map((s) => {
          const stock = stockOf(s.stock);
          return (
            <Link key={s.id} href={`/squads/${s.code ?? s.id}`} className="row">
              <Logo icon={stock.icon} symbol={stock.symbol} />
              <div className="col">
                <div className="t">{t('common.seatPrice', { symbol: stock.symbol ?? t('common.stock'), price: usdc(s.seatPrice, 0) })}</div>
                <div className="s">{t('common.seats', { taken: s.seatsTaken, total: s.seats })} · {t('squads.left', { n: s.seatsLeft })} · {timeLeft(s.deadline, t)}</div>
                <div className="bar"><i style={{ width: `${(s.seatsTaken / s.seats) * 100}%` }} /></div>
              </div>
            </Link>
          );
        })}
      </div>
    </>
  );
}
