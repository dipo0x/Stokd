'use client';

import { PopWindow } from '@/components/PopWindow';
import { ProfileForm } from '@/components/ProfileForm';
import { UserAvatar } from '@/components/UserAvatar';
import Link from 'next/link';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { ConfirmWindow } from '@/components/ConfirmWindow';
import { Icon } from '@/components/Icon';
import { LoadError } from '@/components/LoadError';
import { applyTheme, savedTheme, THEME_ICONS, THEMES, type ThemeChoice } from '@/components/ThemeToggle';
import { Skel } from '@/components/ui';
import { ResidenceLine } from '@/components/Residence';
import { SecuritySettings } from '@/components/SecuritySettings';
import { api, ApiError, type PushPrefs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { short, usdc } from '@/lib/format';
import { LOCALES, useI18n, useT, type Key } from '@/lib/i18n';
import { countryByCode } from '@/lib/countries';
import { avatarIds, avatars, type AvatarId } from '@/lib/avatarArt';

type Tab = 'account' | 'security' | 'prefs' | 'agents';
const TABS: Record<Tab, Key> = { account: 'settings.tab.account', security: 'settings.tab.security', prefs: 'settings.tab.prefs', agents: 'settings.tab.agents' };

/**
 * Account, security, preferences and connected AI apps. The tab is in the URL hash so a link can open one directly
 * (the security alert emails open /settings#security).
 */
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
    <div className="setp">
      <div className="head"><div><h1>{t('settings.title')}</h1><div className="sub">{t('settings.sub')}</div></div></div>
      <ProfileHero />
      <Segmented
        className="set-tabs"
        value={tab}
        onChange={choose}
        options={(Object.keys(TABS) as Tab[]).map((x) => ({ value: x, label: <><Icon name={TAB_ICONS[x]} size={16} />{t(TABS[x])}</> }))}
      />
      {/* Keyed by tab, so each switch replays the cards rising in. */}
      <div key={tab} className="set-panel">
        {tab === 'account' && <Account />}
        {tab === 'security' && <SecuritySettings />}
        {tab === 'prefs' && <Preferences />}
        {tab === 'agents' && <Agents />}
      </div>
    </div>
  );
}

const TAB_ICONS: Record<Tab, string> = { account: 'user', security: 'shield', prefs: 'sliders', agents: 'plug' };

/**
 * A row of choices with one pill that slides to the picked one (the tabs, and the theme). The pill is measured from
 * the chosen button, so labels of any length and any language fit.
 */
function Segmented<V extends string>({ value, onChange, options, className = '' }: { value: V | null; onChange: (v: V) => void; options: { value: V; label: React.ReactNode }[]; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [pill, setPill] = useState<{ x: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const measure = () => {
      const on = box.current?.querySelector<HTMLElement>('button.on');
      setPill(on ? { x: on.offsetLeft, w: on.offsetWidth } : null);
    };
    measure();
    window.addEventListener('resize', measure);
    void document.fonts?.ready.then(measure);
    return () => window.removeEventListener('resize', measure);
  }, [value]);
  return (
    <div ref={box} className={`seg ${className}`} role="tablist">
      {pill && <span className="seg-pill" style={{ transform: `translateX(${pill.x}px)`, width: pill.w }} aria-hidden />}
      {options.map((o) => (
        <button key={o.value} type="button" role="tab" aria-selected={o.value === value} className={o.value === value ? 'on' : ''} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** "NG" → 🇳🇬 */
const flag = (code: string) => String.fromCodePoint(...[...code.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));

/**
 * Who you are, at the top of every tab: your picture large over a glow in its own colour, your @handle, where you
 * live and since when. Edit (or Set up) opens the same profile form as onboarding.
 */
function ProfileHero() {
  const t = useT();
  const { locale } = useI18n();
  const { user } = useAuth();
  const [editing, setEditing] = useState(false);
  const glow = isAvatarId(user?.avatar) ? avatars[user.avatar].bg : 'var(--gold-soft)';
  const country = user?.country ? countryByCode(user.country) : undefined;
  return (
    <section className={`set-hero ${user ? '' : 'empty'}`} style={{ '--hero': glow } as React.CSSProperties}>
      <div className="set-hero-glow" aria-hidden />
      <div className="set-hero-face">
        <UserAvatar avatar={user?.avatar} name={user?.handle ?? 'S'} size={76} />
      </div>
      <div className="set-hero-text">
        <div className="set-hero-name">{user?.handle ? `@${user.handle}` : t('profile.none')}</div>
        <div className="set-hero-meta">
          {user ? (
            <>
              {country && <span className="set-chip">{flag(country.code)} {country.name}</span>}
              {user.createdAt && (
                <span className="set-chip"><Icon name="clock" size={13} />{t('settings.since')} {new Date(user.createdAt).toLocaleDateString(locale, { month: 'short', year: 'numeric' })}</span>
              )}
            </>
          ) : (
            <span>{t('profile.noneSub')}</span>
          )}
        </div>
      </div>
      <button className="btn sm set-hero-btn" onClick={() => setEditing(true)}>{user ? t('profile.edit') : t('profile.setUp')}</button>
      {editing && (
        <PopWindow title={user ? t('profile.edit') : t('profile.setUp')} sub={t('profile.sub')} closeLabel={t('withdraw.cancel')} onClose={() => setEditing(false)}>
          <ProfileForm onSaved={() => setEditing(false)} />
        </PopWindow>
      )}
    </section>
  );
}

const isAvatarId = (v: string | null | undefined): v is AvatarId => Boolean(v && (avatarIds as string[]).includes(v));

function Line({ k, sub, icon, tone, children }: { k: string; sub?: string; icon?: string; tone?: 'danger'; children: React.ReactNode }) {
  return (
    <div className={`set-line ${tone ?? ''}`}>
      {icon && <span className="set-ico" aria-hidden><Icon name={icon} size={17} /></span>}
      <div className="col"><div className="t">{k}</div>{sub && <div className="s">{sub}</div>}</div>
      <div className="set-ctl">{children}</div>
    </div>
  );
}

function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return <button role="switch" aria-checked={on} aria-label={label} className={`switch set-switch ${on ? 'on' : ''}`} onClick={() => onChange(!on)} disabled={disabled}><i /></button>;
}

/** Whether others can see your portfolio. Shown at once, saved on the server, and put back if that fails. */
function PortfolioVisibility() {
  const { t } = useI18n();
  const { user, setProfile } = useAuth();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  if (!user?.handle) return null;
  const on = user.portfolioPublic ?? true;
  const change = async (value: boolean) => {
    setError(null);
    setProfile({ ...user, portfolioPublic: value });
    try {
      await api.setPortfolioPublic(value);
      void qc.invalidateQueries({ queryKey: ['portfolio', user.handle] });
    } catch (err) {
      setProfile({ ...user, portfolioPublic: !value });
      setError(err instanceof ApiError ? err.message : t('common.sendFailed'));
    }
  };
  return (
    <Line icon="users" k={t('settings.publicPortfolio')} sub={error ?? t(on ? 'settings.publicPortfolio.on' : 'settings.publicPortfolio.off')}>
      <Switch on={on} onChange={change} label={t('settings.publicPortfolio')} />
    </Line>
  );
}

/** The country row (from Residence.tsx) with its pin icon. */
const PinLine = (p: { k: string; sub?: string; children: React.ReactNode }) => <Line icon="pin" {...p} />;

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
        <Line icon="at" k={t('settings.handle')}><span className="set-val">{user?.handle ? `@${user.handle}` : '–'}</span></Line>
        <Line icon="mail" k={t('settings.email')}><span className="set-val">{email.data ? email.data.email ?? t('settings.noEmail') : <span className="set-shimmer" />}</span></Line>
        <Line icon="wallet" k={t('settings.wallet')} sub={t('settings.wallet.note')}>
          <button type="button" className={`set-addr ${copied ? 'done' : ''}`} onClick={copy} title={t('settings.copy')}>
            <span className="num">{address ? short(address) : '–'}</span>
            <Icon name={copied ? 'check' : 'copy'} size={14} />
            <span className="set-addr-note" aria-live="polite">{copied ? t('settings.copied') : ''}</span>
          </button>
          {address && <a className="btn ghost sm set-ext" href={`https://basescan.org/address/${address}`} target="_blank" rel="noreferrer">{t('settings.explorer')}<Icon name="ext" size={14} /></a>}
        </Line>
        <ResidenceLine Line={PinLine} />
        <PortfolioVisibility />
        {user?.createdAt && <Line icon="clock" k={t('settings.since')}><span className="set-val">{new Date(user.createdAt).toLocaleDateString(locale, { month: 'long', day: 'numeric', year: 'numeric' })}</span></Line>}
      </section>
      <section className="card set-card">
        <Line icon="out" k={t('settings.signout')} sub={t('settings.signout.body')}><button className="btn ghost sm" onClick={signOut}>{t('settings.signout')}</button></Line>
      </section>
      <section className="card set-card set-danger">
        <Line icon="trash" tone="danger" k={t('settings.delete')} sub={del.note ?? t('settings.delete.body')}>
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
      <section className="card set-card">
        <Line icon="palette" k={t('settings.theme')} sub={t('settings.theme.sub')}>
          <Segmented
            className="set-theme-seg"
            value={theme}
            onChange={(c) => { applyTheme(c); setTheme(c); }}
            options={THEMES.map((c) => ({ value: c, label: <span className="set-theme">{THEME_ICONS[c]}{t(`theme.${c}` as Key)}</span> }))}
          />
        </Line>
        <Line icon="globe" k={t('settings.language')} sub={t('settings.language.sub')}>
          <select className="input set-select" value={locale} onChange={(e) => setLocale(e.target.value as typeof locale)}>
            {LOCALES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
          </select>
        </Line>
        <Line icon="mail" k={t('settings.emails')} sub={t('settings.emails.sub')}>
          {email.data ? <Switch on={email.data.optIn} onChange={setOptIn} label={t('settings.emails')} disabled={!email.data.email} /> : <span className="set-shimmer sw" />}
        </Line>
      </section>
      <section className="card set-card">
        <div className="set-title"><span className="set-ico" aria-hidden><Icon name="bell" size={17} /></span><div><div className="t">{t('settings.push')}</div><div className="s">{t('settings.push.sub')}</div></div></div>
        {(push.isError && !push.data) ? (
          <LoadError error={push.error} onRetry={() => push.refetch()} />
        ) : (
          <>
            <Line icon="users" k={t('settings.push.squads')} sub={t('settings.push.squads.sub')}>
              {push.data ? <Switch on={push.data.squadAlerts} onChange={(v) => setPush({ squadAlerts: v })} label={t('settings.push.squads')} /> : <span className="set-shimmer sw" />}
            </Line>
            <Line icon="gift" k={t('settings.push.boosts')} sub={t('settings.push.boosts.sub')}>
              {push.data ? <Switch on={push.data.boostAlerts} onChange={(v) => setPush({ boostAlerts: v })} label={t('settings.push.boosts')} /> : <span className="set-shimmer sw" />}
            </Line>
          </>
        )}
      </section>
      {error && <div className="err">{error}</div>}
    </>
  );
}

function Agents() {
  const { locale, t } = useI18n();
  const qc = useQueryClient();
  const view = useQuery({ queryKey: ['agents'], queryFn: api.agents });
  const [busy, setBusy] = useState<string | null>(null);
  // The connection waiting for "are you sure?".
  const [asking, setAsking] = useState<{ id: string; name: string } | null>(null);
  const when = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : t('agents.notYet'));
  const revoke = async (id: string) => {
    setBusy(id);
    try {
      await api.revokeAgent(id);
      await qc.invalidateQueries({ queryKey: ['agents'] });
    } finally {
      setBusy(null);
      setAsking(null);
    }
  };
  if (view.isError && !view.data) return <LoadError error={view.error} onRetry={() => view.refetch()} />;
  if (!view.data) return <Skel h={200} />;
  const v = view.data;
  return (
    <>
      {asking && (
        <ConfirmWindow
          title={t('agents.conn.confirmTitle', { name: asking.name })}
          body={t('agents.conn.confirmBody')}
          confirmLabel={t('agents.conn.remove')}
          busy={busy === asking.id}
          onConfirm={() => void revoke(asking.id)}
          onClose={() => setAsking(null)}
        />
      )}
      <section className="card set-card">
        <div className="set-title"><span className="set-ico" aria-hidden><Icon name="plug" size={17} /></span><div><div className="t">{t('settings.tab.agents')}</div><div className="s">{t('settings.agents.sub')}</div></div></div>
        {v.connections.length === 0 ? (
          <div className="set-line"><div className="s">{t('agents.conn.empty')}</div></div>
        ) : (
          v.connections.map((c) => (
            <div key={c.id} className="set-line">
              <div className="ag-dot" />
              <div className="col"><div className="t">{c.name}</div><div className="s">{t('agents.conn.meta', { created: when(c.createdAt), used: when(c.lastUsedAt) })}</div></div>
              <div className="set-ctl"><button className="btn ghost sm" onClick={() => setAsking({ id: c.id, name: c.name })} disabled={busy === c.id}>{busy === c.id ? t('common.removing') : t('agents.conn.remove')}</button></div>
            </div>
          ))
        )}
      </section>
      <section className="card set-card">
        <Line icon="shield" k={t('settings.agents.limits')} sub={v.limits ? t('settings.agents.limitsOn', { perTrade: usdc(v.limits.perTrade, 0), daily: usdc(v.limits.daily, 0) }) : t('settings.agents.limitsOff')}>
          <Link className="btn ghost sm" href="/agents">{t('settings.agents.manage')}</Link>
        </Line>
      </section>
    </>
  );
}
