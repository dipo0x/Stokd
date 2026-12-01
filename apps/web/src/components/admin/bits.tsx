'use client';

/** Small pieces the admin tables and panels share: money, dates, badges, people, links to explorers. */
import { useState, type ReactNode } from 'react';

import { Icon } from '@/components/Icon';
import { LogoImg } from '@/components/LogoImg';
import { UserAvatar } from '@/components/UserAvatar';
import { countryByCode } from '@/lib/countries';

/** USDC base units (6 decimals) to dollars. */
export const dollars = (base: string | number | null | undefined) => Number(base ?? 0) / 1e6;

export const money = (base: string | number | null | undefined, digits = 2) =>
  dollars(base).toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: digits, maximumFractionDigits: digits });

/** $1.2K, $3.4M. */
export const moneyShort = (n: number) =>
  n >= 1000 ? `$${new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n)}` : `$${n.toLocaleString('en-US', { maximumFractionDigits: n < 10 ? 2 : 0 })}`;

export const num = (n: number | string | null | undefined) => Number(n ?? 0).toLocaleString('en-US');

export const when = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '–';

export const dateOnly = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '–';

/** "3m ago", "in 2d". */
export function ago(iso: string | null | undefined) {
  if (!iso) return '–';
  const ms = new Date(iso).getTime() - Date.now();
  const abs = Math.abs(ms);
  const [n, u] =
    abs < 60_000 ? [Math.round(abs / 1000), 's'] : abs < 3_600_000 ? [Math.round(abs / 60_000), 'm'] : abs < 86_400_000 ? [Math.round(abs / 3_600_000), 'h'] : abs < 2_592_000_000 ? [Math.round(abs / 86_400_000), 'd'] : abs < 31_536_000_000 ? [Math.round(abs / 2_592_000_000), 'mo'] : [Math.round(abs / 31_536_000_000), 'y'];
  return ms < 0 ? `${n}${u} ago` : `in ${n}${u}`;
}

export const shortAddr = (a: string | null | undefined) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : '–');

/** Flag emoji from a two-letter country code. */
export const flag = (code: string | null | undefined) =>
  code && /^[A-Za-z]{2}$/.test(code) ? String.fromCodePoint(...[...code.toUpperCase()].map((c) => 0x1f1a5 + c.charCodeAt(0))) : '';

export const countryName = (code: string | null | undefined) => (code ? (countryByCode(code)?.name ?? code) : 'Not set');

const BASESCAN: Record<number, string> = { 8453: 'https://basescan.org', 84532: 'https://sepolia.basescan.org' };
export const txUrl = (hash: string, chainId = 8453) => `${BASESCAN[chainId] ?? BASESCAN[8453]}/tx/${hash}`;
export const addrUrl = (a: string, chainId = 8453) => `${BASESCAN[chainId] ?? BASESCAN[8453]}/address/${a}`;
export const solTxUrl = (sig: string) => `https://solscan.io/tx/${sig}`;
export const easUrl = (uid: string) => `https://base.easscan.org/attestation/view/${uid}`;

type Tone = 'good' | 'bad' | 'warn' | 'info' | 'mute' | 'violet';

export function Badge({ tone = 'mute', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`ad-badge ${tone}`}>{children}</span>;
}

const STATUS: Record<string, Tone> = {
  open: 'info', filled: 'good', refunded: 'mute', overdue: 'warn',
  success: 'good', pending: 'warn', failure: 'bad', refund: 'mute',
  active: 'good', revoked: 'mute',
  web: 'info', ios: 'violet', android: 'good',
};

export function StatusBadge({ value }: { value: string | null | undefined }) {
  const v = value ?? 'unknown';
  return (
    <span className="cap">
      <Badge tone={STATUS[v] ?? 'mute'}>{v}</Badge>
    </span>
  );
}

/** Opens in a new tab and doesn't trigger the row's click. */
export function Ext({ href, children, title }: { href: string; children: ReactNode; title?: string }) {
  return (
    <a className="ad-ext" href={href} target="_blank" rel="noreferrer noopener" title={title} onClick={(e) => e.stopPropagation()}>
      {children}
      <Icon name="ext" size={12} />
    </a>
  );
}

export function Copy({ text, label }: { text: string; label?: ReactNode }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="ad-copy"
      title="Copy"
      onClick={(e) => {
        e.stopPropagation();
        void navigator.clipboard?.writeText(text).then(() => {
          setDone(true);
          window.setTimeout(() => setDone(false), 1200);
        });
      }}
    >
      <span className="mono">{label ?? shortAddr(text)}</span>
      <Icon name={done ? 'check' : 'copy'} size={12} />
    </button>
  );
}

/** Avatar, handle and wallet in one cell. Clicking the person opens them, when `onOpen` is given. */
export function Person({ handle, avatar, address, onOpen }: { handle: string | null | undefined; avatar?: string | null; address: string | null | undefined; onOpen?: () => void }) {
  const body = (
    <>
      <UserAvatar avatar={avatar} name={handle ?? 'S'} size={28} />
      <span className="ad-person-txt">
        <b>{handle ? `@${handle}` : <em>No profile</em>}</b>
        <small className="mono">{shortAddr(address)}</small>
      </span>
    </>
  );
  return onOpen ? (
    <button type="button" className="ad-person link" onClick={(e) => { e.stopPropagation(); onOpen(); }}>
      {body}
    </button>
  ) : (
    <span className="ad-person">{body}</span>
  );
}

export function StockCell({ symbol, icon, name }: { symbol: string | null | undefined; icon?: string | null; name?: string | null }) {
  const sym = (symbol ?? '?').replace(/c$/, '');
  return (
    <span className="ad-stock">
      <LogoImg icon={icon} className="ad-stock-logo" fallback={<span className="ad-stock-logo fb">{sym.slice(0, 2)}</span>} />
      <span>
        <b>{sym}</b>
        {name && <small>{name}</small>}
      </span>
    </span>
  );
}

/** Seats taken out of seats, as a bar. */
export function Fill({ taken, of }: { taken: number; of: number }) {
  const p = of ? taken / of : 0;
  return (
    <span className="ad-fill" title={`${taken} of ${of} seats`}>
      <span className="ad-fill-bar">
        <i style={{ width: `${p * 100}%` }} className={p >= 1 ? 'full' : p >= 0.8 ? 'near' : ''} />
      </span>
      <small>
        {taken}/{of}
      </small>
    </span>
  );
}

export const Yes = ({ on, title }: { on: boolean; title?: string }) => (
  <span className={`ad-yes ${on ? 'on' : ''}`} title={title} aria-label={on ? 'Yes' : 'No'}>
    {on ? <Icon name="check" size={14} /> : '–'}
  </span>
);

/** A headline number with an optional change against the period before. */
export function Kpi({ label, value, sub, delta, icon, tone }: { label: string; value: ReactNode; sub?: ReactNode; delta?: number | null; icon: string; tone?: string }) {
  return (
    <div className="ad-kpi" style={tone ? ({ '--kc': tone } as React.CSSProperties) : undefined}>
      <div className="ad-kpi-top">
        <span className="ad-kpi-ico">
          <Icon name={icon} size={16} />
        </span>
        <span>{label}</span>
        {delta != null && Number.isFinite(delta) && (
          <em className={delta > 0 ? 'up' : delta < 0 ? 'down' : ''}>
            {delta > 0 ? '▲' : delta < 0 ? '▼' : '■'} {Math.abs(Math.round(delta))}%
          </em>
        )}
      </div>
      <b className="ad-kpi-v">{value}</b>
      {sub && <small>{sub}</small>}
    </div>
  );
}

export function Panel({ title, sub, action, children, className = '' }: { title: string; sub?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`ad-panel ${className}`}>
      <header>
        <div>
          <h3>{title}</h3>
          {sub && <p>{sub}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

export function Segment<V extends string | number>({ value, options, onChange }: { value: V; options: { value: V; label: string }[]; onChange: (v: V) => void }) {
  return (
    <div className="ad-seg" role="tablist">
      {options.map((o) => (
        <button key={String(o.value)} type="button" role="tab" aria-selected={o.value === value} className={o.value === value ? 'on' : ''} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
