'use client';

import Link from 'next/link';

import { DataTable, type Column } from '@/components/admin/DataTable';
import { addrUrl, Badge, dateOnly, dollars, Ext, money, StockCell, Yes } from '@/components/admin/bits';
import { adminApi, type AdminStock } from '@/lib/adminApi';

const compact = (v: string | null) => (v == null ? '–' : new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 }).format(Number(v)));
const yesNo = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
];

export default function AdminStocks() {
  const columns: Column<AdminStock>[] = [
    { key: 'stock', label: 'Stock', sort: 'symbol', render: (s) => <StockCell symbol={s.symbol} icon={s.icon} name={s.name} />, csv: (s) => s.symbol },
    { key: 'name', label: 'Company', sort: 'name', optional: true, render: (s) => s.name, csv: (s) => s.name },
    { key: 'active', label: 'Listed', align: 'center', render: (s) => <Yes on={s.active} />, csv: (s) => s.active },
    { key: 'feed', label: 'Chainlink feed', align: 'center', render: (s) => (s.price_feed ? <Ext href={addrUrl(s.price_feed)}>Feed</Ext> : <span className="muted">–</span>), csv: (s) => s.price_feed },
    { key: 'supply', label: 'Supply', sort: 'supply', align: 'right', render: (s) => (Number(s.total_supply) > 0 ? compact(s.total_supply) : <Badge>Not minted</Badge>), csv: (s) => s.total_supply },
    { key: 'squads', label: 'Squads', sort: 'squads', align: 'right', render: (s) => (s.squads ? <b>{s.squads}</b> : <span className="muted">0</span>), csv: (s) => s.squads },
    { key: 'open', label: 'Open', align: 'right', render: (s) => s.open_squads || <span className="muted">0</span>, csv: (s) => s.open_squads },
    { key: 'volume', label: 'Squad volume', sort: 'volume', align: 'right', render: (s) => <span className={dollars(s.volume) ? '' : 'muted'}>{money(s.volume, 0)}</span>, csv: (s) => dollars(s.volume) },
    { key: 'alerts', label: 'Alerts', sort: 'alerts', align: 'right', render: (s) => s.alerts || <span className="muted">0</span>, csv: (s) => s.alerts },
    { key: 'created', label: 'Minted 30d', sort: 'created', align: 'right', render: (s) => (s.created_30d ? <span className="good">+{s.created_30d}</span> : <span className="muted">0</span>), csv: (s) => s.created_30d },
    { key: 'redeemed', label: 'Redeemed 30d', sort: 'redeemed', align: 'right', render: (s) => (s.redeemed_30d ? <span className="bad">−{s.redeemed_30d}</span> : <span className="muted">0</span>), csv: (s) => s.redeemed_30d },
    { key: 'multiplier', label: 'Multiplier', optional: true, align: 'right', render: (s) => s.multiplier.toFixed(4), csv: (s) => s.multiplier },
    { key: 'isin', label: 'ISIN', optional: true, render: (s) => <span className="mono">{s.isin ?? '–'}</span>, csv: (s) => s.isin },
    { key: 'firstMint', label: 'First minted', sort: 'firstMint', optional: true, render: (s) => dateOnly(s.first_mint_at), csv: (s) => s.first_mint_at },
    { key: 'links', label: '', render: (s) => (
      <span className="ad-links">
        <Link href={`/stocks/${s.address}`} onClick={(e) => e.stopPropagation()}>Page</Link>
        <Ext href={addrUrl(s.address)}>Token</Ext>
      </span>
    ), csv: (s) => s.address },
  ];
  return (
    <div className="ad-page">
      <DataTable
        id="stocks"
        fetch={adminApi.stocks}
        columns={columns}
        defaultSort="squads"
        search="Search symbol, company, ISIN or address"
        dateLabel="First minted"
        rowKey={(s) => s.address}
        filters={[
          { key: 'active', label: 'Listed', options: yesNo },
          { key: 'feed', label: 'Chainlink feed', options: yesNo },
          { key: 'minted', label: 'Minted', options: yesNo },
          { key: 'squads', label: 'Has squads', options: yesNo },
        ]}
      />
    </div>
  );
}
