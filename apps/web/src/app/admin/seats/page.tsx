'use client';

import { DataTable, type Column } from '@/components/admin/DataTable';
import { ago, Badge, dollars, Ext, money, Person, shortAddr, StatusBadge, StockCell, txUrl, when } from '@/components/admin/bits';
import { useUserPanel } from '@/components/admin/UserPanel';
import { adminApi, type AdminSeat } from '@/lib/adminApi';

export default function AdminSeats() {
  const panel = useUserPanel();
  const columns: Column<AdminSeat>[] = [
    { key: 'taken', label: 'Taken', sort: 'taken', render: (s) => <span title={when(s.taken_at)}>{ago(s.taken_at)}</span>, csv: (s) => s.taken_at },
    { key: 'member', label: 'Member', render: (s) => <Person handle={s.member_handle} address={s.member} onOpen={s.member_id ? () => panel.open(s.member_id!) : undefined} />, csv: (s) => s.member_handle ?? s.member },
    { key: 'stock', label: 'Stock', sort: 'symbol', render: (s) => <StockCell symbol={s.symbol} icon={s.icon} />, csv: (s) => s.symbol },
    { key: 'squad', label: 'Squad', sort: 'squad', render: (s) => <span className="mono">#{s.squad_id}</span>, csv: (s) => s.squad_id },
    { key: 'status', label: 'Squad status', render: (s) => <StatusBadge value={s.status} />, csv: (s) => s.status },
    { key: 'amount', label: 'Paid', sort: 'amount', align: 'right', render: (s) => <b>{money(s.amount)}</b>, csv: (s) => dollars(s.amount) },
    { key: 'payer', label: 'Paid by', render: (s) => (s.payer === s.member ? <span className="muted">Themself</span> : <Badge tone="violet">Friend {shortAddr(s.payer)}</Badge>), csv: (s) => s.payer },
    { key: 'refunded', label: 'Refunded', render: (s) => (s.refunded ? <Badge>Refunded</Badge> : <span className="muted">–</span>), csv: (s) => s.refunded },
    { key: 'tx', label: 'On Base', render: (s) => <Ext href={txUrl(s.tx_hash, s.chain_id)}>tx</Ext>, csv: (s) => s.tx_hash },
  ];
  return (
    <div className="ad-page">
      <DataTable
        id="seats"
        fetch={adminApi.seats}
        columns={columns}
        defaultSort="taken"
        search="Search stock, member, wallet, squad or tx"
        dateLabel="Taken"
        rowKey={(s) => `${s.chain_id}:${s.squad_id}:${s.member}`}
        empty="No seats taken yet"
        filters={[
          { key: 'status', label: 'Squad status', options: [{ value: 'open', label: 'Open' }, { value: 'filled', label: 'Filled' }, { value: 'refunded', label: 'Refunded' }] },
          { key: 'covered', label: 'Paid by a friend', options: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }] },
          { key: 'refunded', label: 'Refunded', options: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }] },
        ]}
      />
    </div>
  );
}
