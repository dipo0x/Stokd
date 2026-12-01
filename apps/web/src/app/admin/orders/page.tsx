'use client';

import { DataTable, type Column } from '@/components/admin/DataTable';
import { ago, Badge, dollars, easUrl, Ext, money, Person, solTxUrl, StatusBadge, StockCell, txUrl, when } from '@/components/admin/bits';
import { useUserPanel } from '@/components/admin/UserPanel';
import { adminApi, type AdminOrder } from '@/lib/adminApi';

export default function AdminOrders() {
  const panel = useUserPanel();
  const columns: Column<AdminOrder>[] = [
    { key: 'created', label: 'Placed', sort: 'created', render: (o) => <span title={when(o.created_at)}>{ago(o.created_at)}</span>, csv: (o) => o.created_at },
    { key: 'user', label: 'Buyer', render: (o) => <Person handle={o.handle} address={o.address} onOpen={() => panel.open(o.user_id)} />, csv: (o) => o.handle ?? o.address },
    { key: 'symbol', label: 'Stock', sort: 'symbol', render: (o) => <StockCell symbol={o.symbol} />, csv: (o) => o.symbol },
    { key: 'amount', label: 'Paid', sort: 'amount', align: 'right', render: (o) => <b>{money(o.amount_in)}</b>, csv: (o) => dollars(o.amount_in) },
    { key: 'status', label: 'Status', sort: 'status', render: (o) => (
      <span className="ad-tags">
        <StatusBadge value={o.status} />
        {o.stage && o.stage !== 'done' && <Badge tone="info">{o.stage.replace(/_/g, ' ')}</Badge>}
      </span>
    ), csv: (o) => o.status },
    { key: 'issuer', label: 'Issuer', render: (o) => <Badge>{o.issuer}</Badge>, csv: (o) => o.issuer },
    { key: 'route', label: 'Route', optional: true, render: (o) => o.route, csv: (o) => o.route },
    { key: 'origin', label: 'From', render: (o) => <Badge tone={o.origin === 'web' ? 'info' : 'violet'}>{o.origin}</Badge>, csv: (o) => o.origin },
    { key: 'receipt', label: 'Base receipt', render: (o) =>
      o.attestation_uid ? <Ext href={easUrl(o.attestation_uid)}>Attested</Ext> : o.receipt_error ? <span className="bad" title={o.receipt_error}>Failing ×{o.receipt_tries}</span> : <span className="muted">–</span>,
      csv: (o) => o.attestation_uid ?? o.receipt_error },
    { key: 'links', label: 'Transactions', render: (o) => (
      <span className="ad-links">
        {o.base_tx && <Ext href={txUrl(o.base_tx)}>Base</Ext>}
        {o.solana_tx && <Ext href={solTxUrl(o.solana_tx)}>Solana</Ext>}
        {!o.base_tx && !o.solana_tx && <span className="muted">–</span>}
      </span>
    ), csv: (o) => [o.base_tx, o.solana_tx].filter(Boolean).join(' ') },
    { key: 'updated', label: 'Updated', sort: 'updated', optional: true, render: (o) => ago(o.updated_at), csv: (o) => o.updated_at },
    { key: 'id', label: 'Relay id', optional: true, render: (o) => <span className="mono">{o.request_id.slice(0, 10)}…</span>, csv: (o) => o.request_id },
  ];
  return (
    <div className="ad-page">
      <p className="ad-intro">Stocks bought outside Base: paid in USDC on Base and delivered on Solana (xStocks, Backpack, Ondo).</p>
      <DataTable
        id="orders"
        fetch={adminApi.orders}
        columns={columns}
        defaultSort="created"
        search="Search stock, buyer, email, Relay id or tx"
        dateLabel="Placed"
        rowKey={(o) => o.request_id}
        empty="No orders yet"
        filters={[
          { key: 'status', label: 'Status', options: ['pending', 'success', 'failure', 'refund'].map((v) => ({ value: v, label: v })) },
          { key: 'issuer', label: 'Issuer', options: ['xstocks', 'backpack', 'ondo'].map((v) => ({ value: v, label: v })) },
          { key: 'route', label: 'Route', options: ['relay', 'ondo'].map((v) => ({ value: v, label: v })) },
          { key: 'origin', label: 'From', options: [{ value: 'phone', label: 'Phone' }, { value: 'web', label: 'Website' }] },
          { key: 'attested', label: 'Base receipt', options: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }] },
        ]}
      />
    </div>
  );
}
