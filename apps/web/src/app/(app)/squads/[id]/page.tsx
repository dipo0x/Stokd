'use client';

import Link from 'next/link';
import { use } from 'react';
import { useQuery } from '@tanstack/react-query';
import { SquadChat } from '@/components/SquadChat';
import { LoadError } from '@/components/LoadError';
import { Skel, Stat, useStockOf } from '@/components/ui';
import { api } from '@/lib/api';
import { short, timeLeft, usdc } from '@/lib/format';
import { useT } from '@/lib/i18n';

export default function SquadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const q = useQuery({ queryKey: ['squad', id], queryFn: () => api.squad(id), refetchInterval: 15_000 });
  const s = q.data?.squad;
  const t = useT();
  const stockOf = useStockOf();
  const symbol = s ? stockOf(s.stock).symbol : null;
  return (
    <>
      <Link href="/squads" className="sub" style={{ display: 'inline-block', marginBottom: 14 }}>{t('squad.back')}</Link>
      {q.isLoading && <Skel h={200} />}
      {(q.isError && !q.data) && <LoadError error={q.error} onRetry={() => q.refetch()} />}
      {s && (
        <>
          <div className="head">
            <div><h1>{t('squad.title', { symbol: symbol ?? t('common.stock') })}</h1><div className="sub">{s.status === 'open' ? timeLeft(s.deadline, t) : t(`squad.status.${s.status}`)}</div></div>
            <span className="pill">{t(`squad.status.${s.status}`)}</span>
          </div>
          <div className="grid g4">
            <Stat k={t('squad.stat.seatPrice')} v={usdc(s.seatPrice, 0)} />
            <Stat k={t('squad.stat.seats')} v={`${s.seatsTaken}/${s.seats}`} />
            <Stat k={t('squad.stat.pooled')} v={usdc(BigInt(s.seatPrice) * BigInt(s.seatsTaken), 0)} />
            <Stat k={t('squad.stat.goal')} v={usdc(BigInt(s.seatPrice) * BigInt(s.seats), 0)} />
          </div>
          <div className="bar" style={{ margin: '16px 0' }}><i style={{ width: `${(s.seatsTaken / s.seats) * 100}%` }} /></div>
          <div className="sq-wrap">
            <div className="sq-split">
              <div>
                <div className="sec"><h2>{t('squad.members')}</h2></div>
                <div className="card flat">
                  {q.data!.members.map((m) => (
                    <div key={m.address} className="row">
                      <div className="col"><div className="t">{m.handle ? `@${m.handle}` : short(m.address)}</div><div className="s">{m.refunded ? t('squad.member.refunded') : t('squad.member.paid', { amount: usdc(m.amount) })}</div></div>
                      {m.shares && <div className="t num">{(Number(m.shares) / 10 ** (s.stock.decimals ?? 8)).toFixed(4)}</div>}
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <div className="sec"><h2>{t('squad.chat.title')}</h2><span className="s">{t('squad.chat.with')}</span></div>
                <SquadChat squadId={id} symbol={symbol} deadline={s.deadline} />
              </div>
            </div>
          </div>
        </>
      )}
    </>
  );
}
