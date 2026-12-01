'use client';

import { DataTable, type Column } from '@/components/admin/DataTable';
import { ago, Badge, countryName, dateOnly, dollars, flag, money, Person, StatusBadge, when, Yes } from '@/components/admin/bits';
import { useUserPanel } from '@/components/admin/UserPanel';
import { adminApi, type AdminUser } from '@/lib/adminApi';
import { countries } from '@/lib/countries';

const yesNo = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
];

export default function AdminUsers() {
  const panel = useUserPanel();
  const columns: Column<AdminUser>[] = [
    { key: 'user', label: 'Person', sort: 'handle', render: (u) => <Person handle={u.handle} avatar={u.avatar} address={u.address} />, csv: (u) => u.handle },
    { key: 'address', label: 'Wallet', optional: true, render: (u) => <span className="mono">{u.address}</span>, csv: (u) => u.address },
    { key: 'email', label: 'Email', render: (u) => (u.email ? <span className={u.email_opt_in ? '' : 'muted'} title={u.email_opt_in ? 'Gets emails' : 'Unsubscribed'}>{u.email}</span> : <span className="muted">–</span>), csv: (u) => u.email },
    { key: 'country', label: 'Country', sort: 'country', render: (u) => (u.country ? <span title={countryName(u.country)}>{flag(u.country)} {u.country}</span> : <span className="muted">–</span>), csv: (u) => u.country },
    { key: 'source', label: 'Signed up on', sort: 'source', render: (u) => (u.signup_source ? <StatusBadge value={u.signup_source} /> : <span className="muted">–</span>), csv: (u) => u.signup_source },
    { key: 'joined', label: 'Joined', sort: 'created', render: (u) => <span title={when(u.created_at)}>{dateOnly(u.created_at)}</span>, csv: (u) => u.created_at },
    { key: 'active', label: 'Last active', sort: 'active', render: (u) => <span title={when(u.last_active)}>{ago(u.last_active)}</span>, csv: (u) => u.last_active },
    { key: 'seats', label: 'Seats', sort: 'seats', align: 'right', render: (u) => u.seats || <span className="muted">0</span>, csv: (u) => u.seats },
    { key: 'invested', label: 'In squads', sort: 'invested', align: 'right', render: (u) => <b className={dollars(u.invested) ? '' : 'muted'}>{money(u.invested)}</b>, csv: (u) => dollars(u.invested) },
    { key: 'orders', label: 'Orders', sort: 'orders', align: 'right', render: (u) => u.orders || <span className="muted">0</span>, csv: (u) => u.orders },
    { key: 'ordered', label: 'Ordered', sort: 'ordered', align: 'right', render: (u) => <span className={dollars(u.ordered) ? '' : 'muted'}>{money(u.ordered)}</span>, csv: (u) => dollars(u.ordered) },
    { key: 'squads', label: 'Squads started', sort: 'squads', align: 'right', optional: true, render: (u) => u.squads_created, csv: (u) => u.squads_created },
    { key: 'eligible', label: 'Non-US', align: 'center', render: (u) => <Yes on={!!u.not_us_person_at} title="Confirmed not a US person" />, csv: (u) => !!u.not_us_person_at },
    { key: 'security', label: 'Security', render: (u) => (
      <span className="ad-tags">
        {u.passkeys > 0 && <Badge tone="good">Passkey</Badge>}
        {u.has_pin && <Badge tone="info">PIN</Badge>}
        {u.agents > 0 && <Badge tone="violet">AI ×{u.agents}</Badge>}
        {!u.passkeys && !u.has_pin && !u.agents && <span className="muted">–</span>}
      </span>
    ), csv: (u) => [u.passkeys ? 'passkey' : '', u.has_pin ? 'pin' : '', u.agents ? `ai:${u.agents}` : ''].filter(Boolean).join(' ') },
    { key: 'solana', label: 'Solana wallet', optional: true, render: (u) => (u.solana_address ? <span className="mono">{u.solana_address.slice(0, 6)}…</span> : <span className="muted">–</span>), csv: (u) => u.solana_address },
  ];
  return (
    <div className="ad-page">
      <DataTable
        id="users"
        fetch={adminApi.users}
        columns={columns}
        defaultSort="created"
        search="Search handle, email, wallet or id"
        dateLabel="Joined"
        rowKey={(u) => u.id}
        onRowClick={(u) => panel.open(u.id)}
        empty="No one has signed up yet"
        filters={[
          { key: 'source', label: 'Signed up on', options: [{ value: 'web', label: 'Website' }, { value: 'ios', label: 'iPhone' }, { value: 'android', label: 'Android' }, { value: 'unknown', label: 'Not recorded' }] },
          { key: 'country', label: 'Country', options: [{ value: 'none', label: 'Not set' }, ...countries.map((c) => ({ value: c.code, label: `${flag(c.code)} ${c.name}` }))] },
          { key: 'invested', label: 'Has bought', options: yesNo },
          { key: 'email', label: 'Email', options: yesNo },
          { key: 'profile', label: 'Handle', options: yesNo },
          { key: 'eligible', label: 'Non-US', options: yesNo },
          { key: 'passkey', label: 'Passkey', options: yesNo },
          { key: 'agent', label: 'AI app', options: yesNo },
        ]}
      />
    </div>
  );
}
