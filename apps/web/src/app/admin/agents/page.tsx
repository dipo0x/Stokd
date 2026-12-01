'use client';

import { DataTable, type Column } from '@/components/admin/DataTable';
import { ago, Badge, dollars, money, Person, when } from '@/components/admin/bits';
import { useUserPanel } from '@/components/admin/UserPanel';
import { adminApi, type AdminAgent } from '@/lib/adminApi';

export default function AdminAgents() {
  const panel = useUserPanel();
  const columns: Column<AdminAgent>[] = [
    { key: 'client', label: 'AI app', sort: 'client', render: (a) => <b>{a.client_name}</b>, csv: (a) => a.client_name },
    { key: 'user', label: 'Person', render: (a) => <Person handle={a.handle} address={a.address} onOpen={a.user_id ? () => panel.open(a.user_id!) : undefined} />, csv: (a) => a.handle ?? a.address },
    { key: 'status', label: 'Status', render: (a) => (a.revoked_at ? <Badge>Removed</Badge> : <Badge tone="good">Active</Badge>), csv: (a) => (a.revoked_at ? 'removed' : 'active') },
    { key: 'created', label: 'Connected', sort: 'created', render: (a) => <span title={when(a.created_at)}>{ago(a.created_at)}</span>, csv: (a) => a.created_at },
    { key: 'used', label: 'Last used', sort: 'used', render: (a) => <span title={when(a.last_used_at)}>{ago(a.last_used_at)}</span>, csv: (a) => a.last_used_at },
    { key: 'revoked', label: 'Removed', sort: 'revoked', optional: true, render: (a) => when(a.revoked_at), csv: (a) => a.revoked_at },
    { key: 'perTrade', label: 'Per trade', align: 'right', render: (a) => (a.per_trade ? money(a.per_trade) : <span className="muted">No limit set</span>), csv: (a) => (a.per_trade ? dollars(a.per_trade) : '') },
    { key: 'daily', label: 'A day', align: 'right', render: (a) => (a.daily ? money(a.daily) : <span className="muted">–</span>), csv: (a) => (a.daily ? dollars(a.daily) : '') },
    { key: 'clientId', label: 'Client id', optional: true, render: (a) => <span className="mono">{a.client_id.slice(0, 12)}…</span>, csv: (a) => a.client_id },
  ];
  return (
    <div className="ad-page">
      <p className="ad-intro">AI apps (Claude, ChatGPT, Grok…) people connected to their Stokd account, and the spend limits they signed.</p>
      <DataTable
        id="agents"
        fetch={adminApi.agents}
        columns={columns}
        defaultSort="created"
        search="Search app, person or wallet"
        dateLabel="Connected"
        rowKey={(a) => a.id}
        empty="No AI apps connected yet"
        filters={[
          { key: 'status', label: 'Status', options: [{ value: 'active', label: 'Active' }, { value: 'revoked', label: 'Removed' }] },
          { key: 'limit', label: 'Spend limit', options: [{ value: 'yes', label: 'Set' }, { value: 'no', label: 'Not set' }] },
        ]}
      />
    </div>
  );
}
