'use client';

import { PopWindow } from '@/components/PopWindow';
import { ProfileForm } from '@/components/ProfileForm';
import { UserAvatar } from '@/components/UserAvatar';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { LoadError } from '@/components/LoadError';
import { applyTheme, savedTheme, THEME_ICONS, THEMES, type ThemeChoice } from '@/components/ThemeToggle';
import { Skel } from '@/components/ui';
import { ResidenceLine } from '@/components/Residence';
import { api, ApiError, type PushPrefs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { short, usdc } from '@/lib/format';
import { LOCALES, useI18n, useT, type Key } from '@/lib/i18n';
import { countryByCode } from '@/lib/countries';

type Tab = 'account' | 'prefs' | 'agents';
const TABS: Record<Tab, Key> = { account: 'settings.tab.account', prefs: 'settings.tab.prefs', agents: 'settings.tab.agents' };

/** Account, preferences and connected AI apps. The tab is in the URL hash so a link can open one directly. */
export default function SettingsPage() {
  const { t } = useI18n();
  const [tab, setTab] = useState<Tab>('account');
  useEffect(() => {
    const h = window.location.hash.slice(1);
    if (h in TABS) setTab(h as Tab);
  }, []);
  const choose = (x: Tab) => {
    setTab(x);
    history.replaceState(null, '', `#${x}`);
  };
  return (
    <>
      <div className="head"><div><h1>{t('settings.title')}</h1><div className="sub">{t('settings.sub')}</div></div></div>
      <div className="tabs" style={{ marginBottom: 18 }}>
        {(Object.keys(TABS) as Tab[]).map((x) => (
          <button key={x} className={x === tab ? 'on' : ''} onClick={() => choose(x)}>{t(TABS[x])}</button>
        ))}
      </div>
      {tab === 'account' && <Account />}
      {tab === 'prefs' && <Preferences />}
      {tab === 'agents' && <Agents />}
    </>
  );
}

function Line({ k, sub, children }: { k: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className="set-line">
      <div className="col"><div className="t">{k}</div>{sub && <div className="s">{sub}</div>}</div>
      <div className="set-ctl">{children}</div>
    </div>
  );
}

function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return <button role="switch" aria-checked={on} aria-label={label} className={`switch ${on ? 'on' : ''}`} onClick={() => onChange(!on)} disabled={disabled}><i /></button>;
}

function Account() {
  const { user, address, signOut } = useAuth();
  const { locale, t } = useI18n();
  const email = useQuery({ queryKey: ['email-prefs'], queryFn: api.emailPrefs });
  const [copied, setCopied] = useState(false);
  const [del, setDel] = useState<{ busy: boolean; note: string | null; error: string | null }>({ busy: false, note: null, error: null });
  const copy = async () => {
    if (!address) return;
    await navigator.clipboard.writeText(address);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const requestDelete = async () => {
    setDel({ busy: true, note: null, error: null });
    try {
      const r = await api.deleteRequest();
      setDel({ busy: false, note: t('settings.delete.sent', { to: r.to }), error: null });
    } catch (err) {
      setDel({ busy: false, note: null, error: err instanceof ApiError ? err.message : t('common.sendFailed') });
    }
  };
  return (
    <>
      <section className="card set-card">
        <Line k={t('settings.handle')}><span className="set-val">{user?.handle ? `@${user.handle}` : '–'}</span></Line>
        <Line k={t('settings.email')}><span className="set-val">{email.data ? email.data.email ?? t('settings.noEmail') : '…'}</span></Line>
        <Line k={t('settings.wallet')} sub={t('settings.wallet.note')}>
          <span className="set-val num">{address ? short(address) : '–'}</span>
          <button className="btn ghost sm" onClick={copy}>{copied ? t('settings.copied') : t('settings.copy')}</button>
          {address && <a className="btn ghost sm" href={`https://basescan.org/address/${address}`} target="_blank" rel="noreferrer">{t('settings.explorer')}</a>}
        </Line>
        <ResidenceLine Line={Line} />
        {user?.createdAt && <Line k={t('settings.since')}><span className="set-val">{new Date(user.createdAt).toLocaleDateString(locale, { month: 'long', day: 'numeric', year: 'numeric' })}</span></Line>}
      </section>
      <section className="card set-card">
        <Line k={t('settings.signout')} sub={t('settings.signout.body')}><button className="btn ghost sm" onClick={signOut}>{t('settings.signout')}</button></Line>
        <Line k={t('settings.delete')} sub={del.note ?? t('settings.delete.body')}>
          <button className="btn ghost sm danger" onClick={requestDelete} disabled={del.busy || !!del.note}>{del.busy ? t('settings.delete.sending') : t('settings.delete.cta')}</button>
        </Line>
        {del.error && <div className="err" style={{ margin: '0 18px 14px' }}>{del.error}</div>}
      </section>
    </>
  );
}

function Preferences() {
  const { locale, setLocale, t } = useI18n();
  const qc = useQueryClient();
  const [theme, setTheme] = useState<ThemeChoice | null>(null);
  useEffect(() => setTheme(savedTheme()), []);
  const email = useQuery({ queryKey: ['email-prefs'], queryFn: api.emailPrefs });
  const push = useQuery({ queryKey: ['push-prefs'], queryFn: api.pushPrefs });
  const [error, setError] = useState<string | null>(null);

  const setOptIn = async (optIn: boolean) => {
    setError(null);
    qc.setQueryData(['email-prefs'], { ...email.data!, optIn });
    try {
      qc.setQueryData(['email-prefs'], await api.setEmailOptIn(optIn));
    } catch {
      setError(t('settings.saveFailed'));
      email.refetch();
    }
  };
  const setPush = async (change: Partial<PushPrefs>) => {
    setError(null);
    qc.setQueryData(['push-prefs'], { ...push.data!, ...change });
    try {
      qc.setQueryData(['push-prefs'], await api.setPushPrefs(change));
    } catch {
      setError(t('settings.saveFailed'));
      push.refetch();
    }
  };

  return (
    <>
      <ProfileCard />
      <section className="card set-card">
        <Line k={t('settings.theme')} sub={t('settings.theme.sub')}>
          <div className="tabs">
            {THEMES.map((c) => (
              <button key={c} className={`set-theme ${c === theme ? 'on' : ''}`} onClick={() => { applyTheme(c); setTheme(c); }}>
                {THEME_ICONS[c]}{t(`theme.${c}` as Key)}
              </button>
            ))}
          </div>
        </Line>
        <Line k={t('settings.language')} sub={t('settings.language.sub')}>
          <select className="input set-select" value={locale} onChange={(e) => setLocale(e.target.value as typeof locale)}>
            {LOCALES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
          </select>
        </Line>
        <Line k={t('settings.emails')} sub={t('settings.emails.sub')}>
          {email.data ? <Switch on={email.data.optIn} onChange={setOptIn} label={t('settings.emails')} disabled={!email.data.email} /> : <Skel h={26} />}
        </Line>
      </section>
      <section className="card set-card">
        <div className="set-title"><div className="t">{t('settings.push')}</div><div className="s">{t('settings.push.sub')}</div></div>
        {push.isError ? (
          <LoadError error={push.error} onRetry={() => push.refetch()} />
        ) : (
          <>
            <Line k={t('settings.push.squads')} sub={t('settings.push.squads.sub')}>
              {push.data ? <Switch on={push.data.squadAlerts} onChange={(v) => setPush({ squadAlerts: v })} label={t('settings.push.squads')} /> : <Skel h={26} />}
            </Line>
            <Line k={t('settings.push.boosts')} sub={t('settings.push.boosts.sub')}>
              {push.data ? <Switch on={push.data.boostAlerts} onChange={(v) => setPush({ boostAlerts: v })} label={t('settings.push.boosts')} /> : <Skel h={26} />}
            </Line>
          </>
        )}
      </section>
      {error && <div className="err">{error}</div>}
    </>
  );
}

/** Your picture, @handle and country, with Edit (the same form the app shows at onboarding). */
function ProfileCard() {
  const t = useT();
  const { user } = useAuth();
  const [editing, setEditing] = useState(false);
  return (
    <section className="card set-card pf-card">
      <div className="pf-me">
        <UserAvatar avatar={user?.avatar} name={user?.handle ?? 'S'} size={56} />
        <div>
          <div className="t">{user?.handle ? `@${user.handle}` : t('profile.none')}</div>
          <div className="s">{user ? (countryByCode(user.country)?.name ?? '') : t('profile.noneSub')}</div>
        </div>
      </div>
      <button className="btn sm" onClick={() => setEditing(true)}>{user ? t('profile.edit') : t('profile.setUp')}</button>
      {editing && (
        <PopWindow title={user ? t('profile.edit') : t('profile.setUp')} sub={t('profile.sub')} closeLabel={t('withdraw.cancel')} onClose={() => setEditing(false)}>
          <ProfileForm onSaved={() => setEditing(false)} />
        </PopWindow>
      )}
    </section>
  );
}

function Agents() {
  const { locale, t } = useI18n();
  const qc = useQueryClient();
  const view = useQuery({ queryKey: ['agents'], queryFn: api.agents });
  const [busy, setBusy] = useState<string | null>(null);
  const when = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : t('agents.notYet'));
  const revoke = async (id: string) => {
    setBusy(id);
    try {
      await api.revokeAgent(id);
      await qc.invalidateQueries({ queryKey: ['agents'] });
    } finally {
      setBusy(null);
    }
  };
  if (view.isError) return <LoadError error={view.error} onRetry={() => view.refetch()} />;
  if (!view.data) return <Skel h={200} />;
  const v = view.data;
  return (
    <>
      <section className="card set-card">
        <div className="set-title"><div className="t">{t('settings.tab.agents')}</div><div className="s">{t('settings.agents.sub')}</div></div>
        {v.connections.length === 0 ? (
          <div className="set-line"><div className="s">{t('agents.conn.empty')}</div></div>
        ) : (
          v.connections.map((c) => (
            <div key={c.id} className="set-line">
              <div className="ag-dot" />
              <div className="col"><div className="t">{c.name}</div><div className="s">{t('agents.conn.meta', { created: when(c.createdAt), used: when(c.lastUsedAt) })}</div></div>
              <div className="set-ctl"><button className="btn ghost sm" onClick={() => revoke(c.id)} disabled={busy === c.id}>{busy === c.id ? t('common.removing') : t('agents.conn.remove')}</button></div>
            </div>
          ))
        )}
      </section>
      <section className="card set-card">
        <Line k={t('settings.agents.limits')} sub={v.limits ? t('settings.agents.limitsOn', { perTrade: usdc(v.limits.perTrade, 0), daily: usdc(v.limits.daily, 0) }) : t('settings.agents.limitsOff')}>
          <Link className="btn ghost sm" href="/agents">{t('settings.agents.manage')}</Link>
        </Line>
      </section>
    </>
  );
}
