'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';

import { ActivityRow, localDay } from '@/components/ActivityRow';
import { EquivalentOrders } from '@/components/EquivalentOrders';
import { LoadError } from '@/components/LoadError';
import { Skel, Stat } from '@/components/ui';
import { api, ApiError, type ActivityItem, type Network } from '@/lib/api';
import { usd } from '@/lib/format';
import { useI18n, type Key } from '@/lib/i18n';

const FILTERS: Record<string, { label: Key; kinds: ActivityItem['kind'][] | null }> = {
  all: { label: 'activity.f.all', kinds: null },
  money: { label: 'activity.f.money', kinds: ['deposit', 'withdrawal', 'refund'] },
  squads: { label: 'activity.f.squads', kinds: ['seat', 'filled', 'refund'] },
  stocks: { label: 'activity.f.stocks', kinds: ['sale', 'filled', 'boost'] },
};

/** Everything that happened on the wallet, newest first, grouped by day. */
export default function ActivityPage() {
  const { locale, t } = useI18n();
  const [network, setNetwork] = useState<Network>('mainnet');
  const [filter, setFilter] = useState<keyof typeof FILTERS>('all');
  const [mail, setMail] = useState<{ busy: boolean; note: string | null; error: string | null }>({ busy: false, note: null, error: null });
  const q = useQuery({ queryKey: ['activity', network], queryFn: () => api.activity(network), refetchInterval: 30_000 });

  const kinds = FILTERS[filter]!.kinds;
  const items = (q.data?.items ?? []).filter((i) => !kinds || kinds.includes(i.kind));
  const moneyIn = (q.data?.items ?? []).reduce((s, i) => s + (i.value && i.value > 0 ? i.value : 0), 0);
  const moneyOut = (q.data?.items ?? []).reduce((s, i) => s + (i.value && i.value < 0 ? -i.value : 0), 0);

  const today = localDay(Date.now());
  const yesterday = localDay(Date.now() - 86_400_000);
  const dayLabel = (d: string) =>
    d === today ? t('activity.today') : d === yesterday ? t('activity.yesterday') : new Date(`${d}T12:00:00`).toLocaleDateString(locale, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  const groups: [string, ActivityItem[]][] = [];
  for (const i of items) {
    const d = localDay(i.at);
    const last = groups[groups.length - 1];
    if (last && last[0] === d) last[1].push(i);
    else groups.push([d, [i]]);
  }

  const statement = async () => {
    setMail({ busy: true, note: null, error: null });
    try {
      const r = await api.statement(network);
      setMail({ busy: false, note: r.to ? t('activity.statement.sent', { to: r.to }) : null, error: null });
    } catch (err) {
      setMail({ busy: false, note: null, error: err instanceof ApiError ? err.message : t('common.sendFailed') });
    }
  };

  return (
    <>
      <div className="head">
        <div><h1>{t('activity.title')}</h1><div className="sub">{t('activity.sub')}</div></div>
        <button className="btn ghost" onClick={statement} disabled={mail.busy}>{mail.busy ? t('activity.statement.sending') : t('activity.statement')}</button>
      </div>
      {(mail.note || mail.error) && <div className={mail.error ? 'err' : 'note-ok'} style={{ margin: '-8px 0 16px' }}>{mail.error ?? mail.note}</div>}

      <div className="grid g3">
        <Stat k={t('activity.in')} v={q.data ? usd(moneyIn) : usd(0)} />
        <Stat k={t('activity.out')} v={q.data ? usd(moneyOut) : usd(0)} />
        <Stat k={t('activity.count')} v={q.data ? q.data.items.length : 0} />
      </div>

      <div className="act-bar">
        <div className="tabs">
          {(['mainnet', 'testnet'] as Network[]).map((n) => (
            <button key={n} className={n === network ? 'on' : ''} onClick={() => setNetwork(n)}>{t(`activity.net.${n}`)}</button>
          ))}
        </div>
        <div className="tabs">
          {Object.entries(FILTERS).map(([k, f]) => (
            <button key={k} className={k === filter ? 'on' : ''} onClick={() => setFilter(k)}>{t(f.label)}</button>
          ))}
        </div>
      </div>

      {q.data && !q.data.depositsOk && <div className="card act-warn">{t('activity.depositsOff')}</div>}
      {q.isLoading && <Skel h={260} />}
      {(q.isError && !q.data) && <LoadError error={q.error} onRetry={() => q.refetch()} />}
      {q.data && groups.length === 0 && <div className="card empty">{t('activity.empty')}</div>}
      {groups.map(([d, list]) => (
        <section key={d} className="act-day">
          <h3>{dayLabel(d)}</h3>
          <div className="card flat">
            {list.map((i) => <ActivityRow key={i.id} item={i} />)}
          </div>
        </section>
      ))}
      {network === 'mainnet' && <EquivalentOrders />}
    </>
  );
}
