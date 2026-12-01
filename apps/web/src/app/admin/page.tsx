'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';

import { AreaChart, BarChart, Donut, Funnel, HBars } from '@/components/admin/charts';
import { countryName, dollars, flag, Kpi, money, moneyShort, num, Panel, Segment, StockCell } from '@/components/admin/bits';
import { LoadError } from '@/components/LoadError';
import { adminApi, type Breakdown } from '@/lib/adminApi';

const RANGES = [
  { value: 7, label: '7d' },
  { value: 30, label: '30d' },
  { value: 90, label: '90d' },
  { value: 180, label: '180d' },
  { value: 365, label: '1y' },
];

const SOURCE: Record<string, string> = { web: 'Website', ios: 'iPhone app', android: 'Android app' };
const parts = (b: Breakdown[], name: (k: string | null) => string) => b.map((x) => ({ label: name(x.key), value: x.n }));
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

export default function AdminOverview() {
  const [days, setDays] = useState(90);
  const [usersView, setUsersView] = useState<'total' | 'new'>('total');
  const ov = useQuery({ queryKey: ['admin', 'overview'], queryFn: adminApi.overview, refetchInterval: 60_000 });
  const ts = useQuery({ queryKey: ['admin', 'timeseries', days], queryFn: () => adminApi.timeseries(days), refetchInterval: 60_000 });

  if (ov.isError && !ov.data) return <LoadError error={ov.error} onRetry={() => void ov.refetch()} />;
  const k = ov.data?.kpis ?? {};
  const n = (key: string) => Number(k[key] ?? 0);
  const series = ts.data?.series ?? [];

  // Running total of accounts across the window, starting from everyone who joined before it.
  let running = ts.data?.usersBefore ?? 0;
  const totalUsers = series.map((d) => ({ label: d.day, value: (running += d.users) }));
  const newUsers = series.map((d) => ({ label: d.day, value: d.users }));
  const inWindow = sum(series.map((d) => d.users));
  const growth = n('users_prev_30d') ? ((n('users_30d') - n('users_prev_30d')) / n('users_prev_30d')) * 100 : null;
  const moneyIn = sum(series.map((d) => dollars(d.seat_volume) + dollars(d.order_volume)));

  return (
    <div className="ad-page">
      <div className="ad-kpis">
        <Kpi icon="users" label="People" value={num(n('users_total'))} sub={`${num(n('users_30d'))} joined in 30 days · ${num(n('users_1d'))} today`} delta={growth} tone="var(--sage)" />
        <Kpi icon="wallet" label="Money in squads" value={money(k.seat_volume, 0)} sub={`${money(k.seat_volume_30d, 0)} in 30 days · ${num(n('seats_total'))} seats`} tone="var(--sky)" />
        <Kpi icon="receipt" label="Off-Base orders" value={money(k.orders_volume, 0)} sub={`${num(n('orders_success'))} filled · ${num(n('orders_pending'))} pending · ${num(n('orders_failed'))} failed`} tone="var(--amber)" />
        <Kpi icon="pie" label="Squads" value={num(n('squads_total'))} sub={`${num(n('squads_open'))} open · ${num(n('squads_filled'))} filled · ${num(n('squads_refunded'))} refunded`} tone="var(--violet)" />
        <Kpi icon="check" label="Investors" value={num(n('investors'))} sub={`${n('users_total') ? Math.round((n('investors') / n('users_total')) * 100) : 0}% of people have bought`} tone="var(--mint)" />
        <Kpi icon="spark" label="AI apps connected" value={num(n('agents_active'))} sub={`${num(n('agent_users'))} people · ${num(n('agent_limits'))} with spend limits`} tone="var(--gold-soft)" />
        <Kpi icon="chart" label="Stocks" value={num(n('stocks_active'))} sub={`${num(n('stocks_with_feed'))} with a Chainlink feed · ${num(n('stocks_minted'))} minted`} tone="var(--sky)" />
        <Kpi icon="bell" label="Price alerts" value={num(n('alerts_active'))} sub={`${num(n('alerts_fired'))} fired · ${num(n('push_devices'))} devices for push`} tone="var(--down)" />
      </div>

      {n('squads_overdue') > 0 && (
        <Link href="/admin/squads?status=overdue" className="ad-alert">
          <b>{n('squads_overdue')} open squad{n('squads_overdue') === 1 ? '' : 's'} past the deadline</b> — waiting to be refunded. Open the list →
        </Link>
      )}

      <div className="ad-range">
        <span>Charts cover the last</span>
        <Segment value={days} options={RANGES} onChange={setDays} />
      </div>

      <div className="ad-grid two">
        <Panel
          title="People"
          sub={usersView === 'total' ? `${num(running)} accounts · +${num(inWindow)} in this range` : `${num(inWindow)} sign-ups in this range`}
          action={<Segment value={usersView} options={[{ value: 'total', label: 'Total' }, { value: 'new', label: 'New a day' }]} onChange={setUsersView} />}
          className="wide"
        >
          {ts.isLoading ? (
            <span className="ad-skel block" />
          ) : usersView === 'total' ? (
            <AreaChart points={totalUsers} format={(v) => num(Math.round(v))} />
          ) : (
            <BarChart stacks={newUsers.map((p) => ({ label: p.label, values: [p.value] }))} series={[{ name: 'Sign-ups', color: 'var(--sage)' }]} format={(v) => num(Math.round(v))} />
          )}
        </Panel>
        <Panel title="Money in" sub={`${moneyShort(moneyIn)} in this range`}>
          {ts.isLoading ? (
            <span className="ad-skel block" />
          ) : (
            <BarChart
              stacks={series.map((d) => ({ label: d.day, values: [dollars(d.seat_volume), dollars(d.order_volume)] }))}
              series={[{ name: 'Squad seats', color: 'var(--sky)' }, { name: 'Off-Base orders', color: 'var(--amber)' }]}
              format={moneyShort}
            />
          )}
        </Panel>
        <Panel title="Activity" sub="Squads started, seats taken, orders and AI apps connected each day">
          {ts.isLoading ? (
            <span className="ad-skel block" />
          ) : (
            <BarChart
              stacks={series.map((d) => ({ label: d.day, values: [d.squads, d.seats, d.orders, d.agents] }))}
              series={[
                { name: 'Squads', color: 'var(--violet)' },
                { name: 'Seats', color: 'var(--sky)' },
                { name: 'Orders', color: 'var(--amber)' },
                { name: 'AI apps', color: 'var(--sage)' },
              ]}
              format={(v) => num(Math.round(v))}
            />
          )}
        </Panel>
      </div>

      <div className="ad-grid three">
        <Panel title="Where people sign up">
          <Donut parts={parts(ov.data?.sources ?? [], (s) => (s ? (SOURCE[s] ?? s) : 'Before tracking'))} center={num(n('users_total'))} sub="people" />
        </Panel>
        <Panel title="Sign-up to first buy" sub="How far people get">
          <Funnel
            steps={[
              { label: 'Signed up', value: n('users_total') },
              { label: 'Picked a handle', value: n('users_with_handle') },
              { label: 'Verified an email', value: n('users_with_email') },
              { label: 'Confirmed not a US person', value: n('users_eligible') },
              { label: 'Bought', value: n('investors') },
            ]}
          />
        </Panel>
        <Panel title="Countries" sub="Top 12 by people">
          <HBars
            items={(ov.data?.countries ?? []).map((c) => ({
              key: c.key ?? 'none',
              value: c.n,
              label: (
                <Link href={`/admin/users?country=${c.key ?? 'none'}`}>
                  {flag(c.key)} {countryName(c.key)}
                </Link>
              ),
            }))}
          />
        </Panel>
        <Panel title="Most-squadded stocks" action={<Link className="ad-more" href="/admin/stocks">All stocks →</Link>}>
          <HBars
            items={(ov.data?.topStocks ?? []).map((s) => ({ key: s.address, value: s.squads, label: <StockCell symbol={s.symbol} icon={s.icon} /> }))}
            format={(v) => `${v} squad${v === 1 ? '' : 's'}`}
          />
        </Panel>
        <Panel title="Off-Base orders" sub="By status">
          <Donut parts={parts(ov.data?.orderStatus ?? [], (s) => s ?? 'unknown')} center={num(n('orders_total'))} sub="orders" />
        </Panel>
        <Panel title="Issuers" sub="Filled volume by who issued the token">
          <HBars items={(ov.data?.issuers ?? []).map((i) => ({ key: i.key ?? '?', value: dollars(i.volume), label: `${i.key} · ${i.n} orders` }))} format={moneyShort} />
        </Panel>
        <Panel title="AI apps" sub="Active connections">
          <HBars items={(ov.data?.agentApps ?? []).map((a) => ({ key: a.key ?? '?', value: a.n, label: a.key ?? '?' }))} />
        </Panel>
        <Panel title="Account security">
          <HBars
            items={[
              { key: 'passkey', value: n('users_with_passkey'), label: 'Have a passkey' },
              { key: 'pin', value: n('users_with_pin'), label: 'Set an app PIN' },
              { key: 'email', value: n('users_email_opt_in'), label: 'Get emails' },
              { key: 'solana', value: n('users_with_solana'), label: 'Linked a Solana wallet' },
              { key: 'nearby', value: n('nearby_on'), label: 'Nearby on' },
            ]}
          />
        </Panel>
        <Panel title="Devices" sub="Registered for push">
          <Donut parts={parts(ov.data?.platforms ?? [], (s) => s ?? '?')} center={num(n('push_devices'))} sub="devices" />
        </Panel>
      </div>
    </div>
  );
}
