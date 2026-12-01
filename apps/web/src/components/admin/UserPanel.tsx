'use client';

/**
 * Everything about one person, in a panel that slides in from the right over any admin page: profile, money in,
 * seats, squads they started, off-Base orders, sign-in and security, connected AI apps, price alerts and their
 * portfolio over 90 days. Opened with useUserPanel().open(id) from any table.
 */
import { useQuery } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { Icon } from '@/components/Icon';
import { LoadError } from '@/components/LoadError';
import { UserAvatar } from '@/components/UserAvatar';
import { adminApi, type UserDetail } from '@/lib/adminApi';
import { AreaChart } from './charts';
import { addrUrl, ago, Badge, Copy, countryName, dollars, easUrl, Ext, flag, money, moneyShort, solTxUrl, StatusBadge, StockCell, txUrl, when } from './bits';

const Ctx = createContext<{ open: (id: string) => void }>({ open: () => {} });
export const useUserPanel = () => useContext(Ctx);

export function UserPanelHost({ children }: { children: ReactNode }) {
  const [id, setId] = useState<string | null>(null);
  const open = useCallback((v: string) => setId(v), []);
  return (
    <Ctx.Provider value={{ open }}>
      {children}
      {id && <UserPanel id={id} onClose={() => setId(null)} />}
    </Ctx.Provider>
  );
}

type Tab = 'overview' | 'seats' | 'squads' | 'orders' | 'security' | 'alerts';

function UserPanel({ id, onClose }: { id: string; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>('overview');
  const [host, setHost] = useState<HTMLElement | null>(null);
  const q = useQuery({ queryKey: ['admin', 'user', id], queryFn: () => adminApi.user(id) });
  useEffect(() => setHost(document.body), []);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onClose]);
  if (!host) return null;
  const d = q.data;
  const u = d?.user;

  const tabs: { key: Tab; label: string; n?: number }[] = [
    { key: 'overview', label: 'Overview' },
    { key: 'seats', label: 'Seats', n: d?.seats.length },
    { key: 'squads', label: 'Squads started', n: d?.created.length },
    { key: 'orders', label: 'Orders', n: d?.orders.length },
    { key: 'security', label: 'Sign-in & apps' },
    { key: 'alerts', label: 'Alerts', n: d?.alerts.length },
  ];

  return createPortal(
    <div className="ad-drawer-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="ad-drawer" role="dialog" aria-modal="true" aria-label="Person">
        <button type="button" className="ad-drawer-x" onClick={onClose} aria-label="Close">
          <Icon name="close" size={18} />
        </button>
        {q.isLoading && (
          <div className="ad-drawer-load">
            <span className="ad-skel" style={{ width: 64, height: 64, borderRadius: 999 }} />
            <span className="ad-skel" style={{ width: 180 }} />
            <span className="ad-skel" style={{ width: 260 }} />
          </div>
        )}
        {q.isError && <LoadError error={q.error} onRetry={() => void q.refetch()} />}
        {d && u && (
          <>
            <header className="ad-drawer-head">
              <UserAvatar avatar={u.avatar} name={u.handle ?? 'S'} size={64} />
              <div>
                <h2>{u.handle ? `@${u.handle}` : 'No profile yet'}</h2>
                <div className="ad-drawer-meta">
                  <Copy text={u.address} />
                  <Ext href={addrUrl(u.address)}>Basescan</Ext>
                  {u.signup_source && <StatusBadge value={u.signup_source} />}
                  {u.not_us_person_at ? <Badge tone="good">Eligible</Badge> : <Badge tone="warn">Not confirmed non-US</Badge>}
                </div>
              </div>
            </header>
            <div className="ad-drawer-stats">
              <Mini k="In squads" v={money(d.seats.filter((s) => !s.refunded && s.member === u.address).reduce((a, s) => a + Number(s.amount), 0))} />
              <Mini k="Off-Base orders" v={money(d.orders.filter((o) => o.status === 'success').reduce((a, o) => a + Number(o.amount_in), 0))} />
              <Mini k="Joined" v={ago(u.created_at)} />
              <Mini k="Portfolio" v={d.snapshots.length ? money(d.snapshots.at(-1)!.value) : '–'} />
            </div>
            <nav className="ad-drawer-tabs" role="tablist">
              {tabs.map((t) => (
                <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={tab === t.key ? 'on' : ''} onClick={() => setTab(t.key)}>
                  {t.label}
                  {t.n != null && <i>{t.n}</i>}
                </button>
              ))}
            </nav>
            <div className="ad-drawer-body">{body(tab, d)}</div>
          </>
        )}
      </aside>
    </div>,
    host,
  );
}

const Mini = ({ k, v }: { k: string; v: ReactNode }) => (
  <div>
    <small>{k}</small>
    <b>{v}</b>
  </div>
);

function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="ad-facts">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v ?? '–'}</dd>
        </div>
      ))}
    </dl>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="ad-drawer-empty">{text}</p>;
}

function body(tab: Tab, d: UserDetail) {
  const u = d.user;
  if (tab === 'overview') {
    return (
      <>
        {d.snapshots.length > 1 && (
          <div className="ad-drawer-chart">
            <h4>Portfolio, last 90 days</h4>
            <AreaChart points={d.snapshots.map((s) => ({ label: s.day, value: dollars(s.value) }))} format={moneyShort} height={140} />
          </div>
        )}
        <Facts
          rows={[
            ['User id', <Copy key="id" text={u.id} label={u.id} />],
            ['Email', u.email ? <>{u.email} {u.email_opt_in ? <Badge tone="good">Emails on</Badge> : <Badge>Unsubscribed</Badge>}</> : 'None'],
            ['Country', u.country ? `${flag(u.country)} ${countryName(u.country)}` : 'Not set'],
            ['Signed up from', u.signup_source ?? 'Before this was recorded'],
            ['Joined', when(u.created_at)],
            ['Profile updated', when(u.updated_at)],
            ['Not a US person since', when(u.not_us_person_at)],
            ['Solana wallet', u.solana_address ? <Copy key="sol" text={u.solana_address} /> : 'None'],
            ['Push: squads / boosts', `${u.push_squads ? 'On' : 'Off'} / ${u.push_boosts ? 'On' : 'Off'}`],
          ]}
        />
      </>
    );
  }
  if (tab === 'seats') {
    if (!d.seats.length) return <Empty text="No seats taken yet." />;
    return (
      <ul className="ad-list">
        {d.seats.map((s) => (
          <li key={s.tx_hash + s.member}>
            <StockCell symbol={s.symbol} icon={s.icon} />
            <span>
              Squad #{s.squad_id} <StatusBadge value={s.status} />
              {s.payer !== s.member && <Badge tone="violet">{s.member === u.address ? 'Paid by a friend' : 'Paid for a friend'}</Badge>}
              {s.refunded && <Badge>Refunded</Badge>}
              <small>{when(s.taken_at)}</small>
            </span>
            <b>{money(s.amount)}</b>
            <Ext href={txUrl(s.tx_hash)}>tx</Ext>
          </li>
        ))}
      </ul>
    );
  }
  if (tab === 'squads') {
    if (!d.created.length) return <Empty text="Hasn't started a squad." />;
    return (
      <ul className="ad-list">
        {d.created.map((s) => (
          <li key={s.squad_id}>
            <StockCell symbol={s.symbol} icon={s.icon} />
            <span>
              Squad #{s.squad_id} <StatusBadge value={s.status === 'open' && new Date(s.deadline) < new Date() ? 'overdue' : s.status} />
              <small>
                {s.seats_taken}/{s.seats} seats · {money(s.seat_price)} a seat · ends {when(s.deadline)}
              </small>
            </span>
            <b>{money(Number(s.seat_price) * s.seats)}</b>
          </li>
        ))}
      </ul>
    );
  }
  if (tab === 'orders') {
    if (!d.orders.length) return <Empty text="No off-Base orders." />;
    return (
      <ul className="ad-list">
        {d.orders.map((o) => (
          <li key={o.request_id}>
            <StockCell symbol={o.symbol} />
            <span>
              <StatusBadge value={o.status} /> <Badge>{o.issuer}</Badge> <Badge>{o.origin}</Badge>
              {o.stage && <Badge tone="info">{o.stage}</Badge>}
              <small>{when(o.created_at)}</small>
            </span>
            <b>{money(o.amount_in)}</b>
            <span className="ad-links">
              {o.base_tx && <Ext href={txUrl(o.base_tx)}>Base</Ext>}
              {o.solana_tx && <Ext href={solTxUrl(o.solana_tx)}>Solana</Ext>}
              {o.attestation_uid && <Ext href={easUrl(o.attestation_uid)}>Receipt</Ext>}
            </span>
          </li>
        ))}
      </ul>
    );
  }
  if (tab === 'security') {
    return (
      <>
        <Facts
          rows={[
            ['App PIN', u.has_pin ? `Set${u.pin_tries ? ` · ${u.pin_tries} wrong tries` : ''}` : 'Not set'],
            ['Signed out everywhere at', when(u.sessions_valid_after)],
            ['Agent limits', d.agentLimits ? `${money(d.agentLimits.per_trade)} a trade · ${money(d.agentLimits.daily)} a day` : 'None'],
          ]}
        />
        <h4 className="ad-sub">Passkeys</h4>
        {d.passkeys.length ? (
          <ul className="ad-list compact">
            {d.passkeys.map((p, k) => (
              <li key={k}>
                <Icon name="shield" size={16} />
                <span>
                  {p.backed_up ? 'Synced passkey' : 'Device-only passkey'} <small>{p.transports ?? ''}</small>
                  <small>Made {when(p.created_at)} · last used {ago(p.last_used_at)}</small>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <Empty text="No passkeys." />
        )}
        <h4 className="ad-sub">Devices for notifications</h4>
        {d.devices.length ? (
          <ul className="ad-list compact">
            {d.devices.map((p, k) => (
              <li key={k}>
                <Icon name="bell" size={16} />
                <span>
                  {p.platform}
                  <small>Since {when(p.created_at)}</small>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <Empty text="No devices registered." />
        )}
        <h4 className="ad-sub">Connected AI apps</h4>
        {d.agents.length ? (
          <ul className="ad-list compact">
            {d.agents.map((a) => (
              <li key={a.id}>
                <Icon name="spark" size={16} />
                <span>
                  {a.client_name} {a.revoked_at ? <Badge>Removed</Badge> : <Badge tone="good">Active</Badge>}
                  <small>
                    Connected {when(a.created_at)} · last used {ago(a.last_used_at)}
                  </small>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <Empty text="No AI apps connected." />
        )}
      </>
    );
  }
  if (!d.alerts.length) return <Empty text="No price alerts." />;
  return (
    <ul className="ad-list">
      {d.alerts.map((a, k) => (
        <li key={k}>
          <StockCell symbol={a.symbol} />
          <span>
            {a.direction === 'above' ? 'Rises above' : 'Falls below'} ${Number(a.target).toLocaleString('en-US')}
            {a.triggered_at ? <Badge tone="good">Fired at ${Number(a.triggered_price).toLocaleString('en-US')}</Badge> : <Badge tone="info">Waiting</Badge>}
            <small>Set {when(a.created_at)}</small>
          </span>
        </li>
      ))}
    </ul>
  );
}
