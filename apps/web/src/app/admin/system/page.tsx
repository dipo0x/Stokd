'use client';

import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';

import { HBars } from '@/components/admin/charts';
import { ago, Badge, Kpi, num, Panel, when } from '@/components/admin/bits';
import { Icon } from '@/components/Icon';
import { LoadError } from '@/components/LoadError';
import { adminApi } from '@/lib/adminApi';

const bytes = (b: number) => {
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = Number(b);
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v < 10 && i ? 1 : 0)} ${u[i]}`;
};

/** An indexer that hasn't moved in this long is probably stuck. */
const STALE_MS = 15 * 60_000;

export default function AdminSystem() {
  const q = useQuery({ queryKey: ['admin', 'system'], queryFn: adminApi.system, refetchInterval: 30_000 });
  const [filter, setFilter] = useState('');
  const tables = useMemo(() => (q.data?.tables ?? []).filter((t) => t.name.includes(filter.toLowerCase())), [q.data, filter]);
  if (q.isError && !q.data) return <LoadError error={q.error} onRetry={() => void q.refetch()} />;
  const s = q.data?.queues ?? {};
  const stuck = (q.data?.cursors ?? []).filter((c) => Date.now() - new Date(c.updated_at).getTime() > STALE_MS);

  return (
    <div className="ad-page">
      <div className="ad-kpis">
        <Kpi icon="server" label="Database" value={s.db_bytes != null ? bytes(s.db_bytes) : '–'} sub={`${q.data?.tables.length ?? 0} tables`} tone="var(--sky)" />
        <Kpi icon="activity" label="Chain events, 24h" value={num(q.data?.events.n)} sub={`Latest block ${ago(q.data?.events.last)}`} tone="var(--sage)" />
        <Kpi icon="bell" label="Push queue" value={num(s.push_pending)} sub={`${num(s.push_dead)} given up · ${num(s.push_receipts_waiting)} awaiting receipts`} tone={s.push_dead ? 'var(--down)' : 'var(--amber)'} />
        <Kpi icon="receipt" label="Base receipts" value={num(s.receipts_pending)} sub={`${num(s.receipts_failing)} failing`} tone={s.receipts_failing ? 'var(--down)' : 'var(--violet)'} />
        <Kpi icon="clock" label="Orders stuck > 1h" value={num(s.orders_stuck)} sub="Pending for over an hour" tone={s.orders_stuck ? 'var(--down)' : 'var(--mint)'} />
        <Kpi icon="in" label="Sign-ins in progress" value={num((s.pairings_open ?? 0) + (s.email_codes_open ?? 0))} sub={`${num(s.pairings_open)} phone QR · ${num(s.email_codes_open)} email codes`} tone="var(--gold-soft)" />
      </div>

      {stuck.length > 0 && (
        <div className="ad-alert bad">
          <b>{stuck.length} indexer{stuck.length === 1 ? '' : 's'} not moving</b> — {stuck.map((c) => c.name).join(', ')} last advanced over 15 minutes ago. Check the worker.
        </div>
      )}

      <div className="ad-grid two">
        <Panel title="Indexers" sub="Last block each one has read, and when">
          <div className="ad-scroll">
            <table className="ad-table">
              <thead>
                <tr>
                  <th>Stream</th>
                  <th>Chain</th>
                  <th style={{ textAlign: 'right' }}>Block</th>
                  <th>Updated</th>
                </tr>
              </thead>
              <tbody>
                {(q.data?.cursors ?? []).map((c) => {
                  const late = Date.now() - new Date(c.updated_at).getTime() > STALE_MS;
                  return (
                    <tr key={c.name}>
                      <td className="mono">{c.name}</td>
                      <td>{c.chain_id === 8453 ? 'Base' : c.chain_id === 84532 ? 'Base Sepolia' : c.chain_id}</td>
                      <td className="mono" style={{ textAlign: 'right' }}>{num(c.last_block)}</td>
                      <td title={when(c.updated_at)}>{late ? <Badge tone="bad">{ago(c.updated_at)}</Badge> : <Badge tone="good">{ago(c.updated_at)}</Badge>}</td>
                    </tr>
                  );
                })}
                {q.data && !q.data.cursors.length && (
                  <tr>
                    <td colSpan={4} className="muted">No indexers have run yet.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Panel>
        <Panel title="Recent errors" sub="Base receipts and push sends that failed">
          {(q.data?.recentErrors ?? []).length ? (
            <ul className="ad-errors">
              {q.data!.recentErrors.map((e, k) => (
                <li key={k}>
                  <Badge tone={e.kind === 'receipt' ? 'violet' : 'warn'}>{e.kind}</Badge>
                  <span>
                    <code title={e.ref}>{e.ref.length > 28 ? `${e.ref.slice(0, 28)}…` : e.ref}</code>
                    <small>{e.error}</small>
                  </span>
                  <em title={when(e.at)}>{ago(e.at)}</em>
                </li>
              ))}
            </ul>
          ) : (
            <div className="ad-ok">
              <Icon name="check" size={18} />
              No errors waiting.
            </div>
          )}
        </Panel>
      </div>

      <Panel
        title="Tables"
        sub="Largest first, with live row counts"
        action={
          <label className="ad-search small">
            <Icon name="search" size={14} />
            <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter tables" aria-label="Filter tables" />
          </label>
        }
      >
        <HBars items={tables.map((t) => ({ key: t.name, value: Number(t.bytes), label: <span><code>{t.name}</code> <small className="muted">{num(t.rows)} rows</small></span> }))} format={bytes} />
      </Panel>
    </div>
  );
}
