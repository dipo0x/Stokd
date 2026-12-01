'use client';

import { DataTable, type Column } from '@/components/admin/DataTable';
import { ago, Badge, dollars, Ext, Fill, money, Person, StatusBadge, StockCell, txUrl, when } from '@/components/admin/bits';
import { useUserPanel } from '@/components/admin/UserPanel';
import { adminApi, type AdminSquad } from '@/lib/adminApi';

const overdue = (s: AdminSquad) => s.status === 'open' && new Date(s.deadline) < new Date();

export default function AdminSquads() {
  const panel = useUserPanel();
  const columns: Column<AdminSquad>[] = [
    { key: 'id', label: 'Squad', sort: 'created', render: (s) => <span className="mono">#{s.id}</span>, csv: (s) => s.id },
    { key: 'stock', label: 'Stock', sort: 'symbol', render: (s) => <StockCell symbol={s.symbol} icon={s.icon} name={s.name} />, csv: (s) => s.symbol },
    { key: 'creator', label: 'Started by', render: (s) => <Person handle={s.creator_handle} address={s.creator} onOpen={s.creator_id ? () => panel.open(s.creator_id!) : undefined} />, csv: (s) => s.creator_handle ?? s.creator },
    { key: 'status', label: 'Status', render: (s) => <StatusBadge value={overdue(s) ? 'overdue' : s.status} />, csv: (s) => (overdue(s) ? 'overdue' : s.status) },
    { key: 'fill', label: 'Seats', sort: 'fill', render: (s) => <Fill taken={s.seats_taken} of={s.seats} />, csv: (s) => `${s.seats_taken}/${s.seats}` },
    { key: 'price', label: 'Seat price', sort: 'price', align: 'right', render: (s) => money(s.seat_price), csv: (s) => dollars(s.seat_price) },
    { key: 'raised', label: 'Raised', sort: 'raised', align: 'right', render: (s) => <b>{money(Number(s.seat_price) * s.seats_taken)}</b>, csv: (s) => dollars(Number(s.seat_price) * s.seats_taken) },
    { key: 'size', label: 'Target', sort: 'size', align: 'right', render: (s) => money(Number(s.seat_price) * s.seats), csv: (s) => dollars(Number(s.seat_price) * s.seats) },
    { key: 'deadline', label: 'Deadline', sort: 'deadline', render: (s) => <span title={when(s.deadline)} className={overdue(s) ? 'warn' : ''}>{s.status === 'open' ? ago(s.deadline) : when(s.deadline)}</span>, csv: (s) => s.deadline },
    { key: 'created', label: 'Started', sort: 'created', render: (s) => <span title={when(s.created_at)}>{ago(s.created_at)}</span>, csv: (s) => s.created_at },
    { key: 'messages', label: 'Chat', sort: 'messages', align: 'right', render: (s) => s.messages || <span className="muted">0</span>, csv: (s) => s.messages },
    { key: 'gate', label: 'Gate', optional: true, render: (s) => (s.gate ? <Badge tone="violet">Token-gated</Badge> : <span className="muted">–</span>), csv: (s) => s.gate },
    { key: 'bought', label: 'Bought', optional: true, align: 'right', render: (s) => (s.usdc_in ? money(s.usdc_in) : <span className="muted">–</span>), csv: (s) => (s.usdc_in ? dollars(s.usdc_in) : '') },
    { key: 'tx', label: 'On Base', render: (s) => (
      <span className="ad-links">
        <Ext href={txUrl(s.created_tx, s.chain_id)}>Start</Ext>
        {s.filled_tx && <Ext href={txUrl(s.filled_tx, s.chain_id)}>Fill</Ext>}
      </span>
    ), csv: (s) => s.created_tx },
  ];
  return (
    <div className="ad-page">
      <DataTable
        id="squads"
        fetch={adminApi.squads}
        columns={columns}
        defaultSort="created"
        search="Search stock, creator, squad number or tx"
        dateLabel="Started"
        rowKey={(s) => `${s.chain_id}:${s.id}`}
        empty="No squads yet"
        filters={[
          { key: 'status', label: 'Status', options: [{ value: 'open', label: 'Open' }, { value: 'overdue', label: 'Past deadline' }, { value: 'filled', label: 'Filled' }, { value: 'refunded', label: 'Refunded' }] },
          { key: 'gated', label: 'Token-gated', options: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }] },
        ]}
      />
    </div>
  );
}
