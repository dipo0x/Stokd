'use client';

/**
 * Settings > Security, the way exchanges lay it out: lock the account in one tap, an anti-phishing code for every
 * email, the devices signed in (each can be signed out), and the account activity log. The security alert emails
 * link here (/settings#security).
 */
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { ConfirmWindow } from '@/components/ConfirmWindow';
import { Icon } from '@/components/Icon';
import { LoadError } from '@/components/LoadError';
import { Skel } from '@/components/ui';
import { api, ApiError, type SecurityEvent } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useI18n, type Key } from '@/lib/i18n';

const CODE = /^[A-Za-z0-9]{4,20}$/;

const EVENT_ICONS: Record<string, string> = {
  sign_in: 'in',
  signed_out_everywhere: 'out',
  session_signed_out: 'out',
  account_locked: 'shield',
  session_stolen: 'shield',
  pin_set: 'settings',
  pin_changed: 'settings',
  pin_tries_reset: 'refresh',
  solana_linked: 'wallet',
  solana_changed: 'wallet',
  agent_connected: 'plug',
  agent_disconnected: 'plug',
  portfolio_private: 'users',
  portfolio_public: 'users',
  anti_phishing_set: 'mail',
  anti_phishing_removed: 'mail',
};

function Row({ icon, k, sub, tone, children }: { icon: string; k: string; sub?: string; tone?: 'danger'; children?: React.ReactNode }) {
  return (
    <div className={`set-line ${tone ?? ''}`}>
      <span className="set-ico" aria-hidden><Icon name={icon} size={17} /></span>
      <div className="col"><div className="t">{k}</div>{sub && <div className="s">{sub}</div>}</div>
      {children && <div className="set-ctl">{children}</div>}
    </div>
  );
}

function useWhen() {
  const { locale } = useI18n();
  const regions = new Intl.DisplayNames([locale], { type: 'region' });
  return {
    time: (iso: string) => new Date(iso).toLocaleString(locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }),
    place: (code: string | null) => {
      if (!code) return null;
      try {
        return regions.of(code) ?? code;
      } catch {
        return code;
      }
    },
  };
}

export function SecuritySettings() {
  return (
    <>
      <LockAccount />
      <AntiPhishing />
      <Devices />
      <Activity />
    </>
  );
}

function LockAccount() {
  const { t } = useI18n();
  const { signOut } = useAuth();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lock = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.lockAccount();
      // This browser was signed out with the rest: leave the signed-in pages.
      signOut();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.sendFailed'));
      setBusy(false);
      setAsking(false);
    }
  };
  return (
    <section className="card set-card set-danger">
      {asking && (
        <ConfirmWindow
          title={t('security.lock.confirmTitle')}
          body={t('security.lock.confirmBody')}
          confirmLabel={t('security.lock.cta')}
          busy={busy}
          onConfirm={() => void lock()}
          onClose={() => setAsking(false)}
        />
      )}
      <Row icon="shield" tone="danger" k={t('security.lock')} sub={t('security.lock.body')}>
        <button className="btn ghost sm danger" onClick={() => setAsking(true)} disabled={busy}>{t('security.lock.cta')}</button>
      </Row>
      {error && <div className="err" style={{ margin: '0 18px 14px' }}>{error}</div>}
    </section>
  );
}

function AntiPhishing() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const current = useQuery({ queryKey: ['anti-phishing'], queryFn: api.antiPhishingCode });
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const save = async (code: string | null) => {
    if (code !== null && !CODE.test(code)) return setNote({ ok: false, text: t('security.phish.bad') });
    setBusy(true);
    setNote(null);
    try {
      qc.setQueryData(['anti-phishing'], await api.setAntiPhishingCode(code));
      void qc.invalidateQueries({ queryKey: ['security-events'] });
      setDraft('');
      setNote(code ? { ok: true, text: t('security.phish.saved') } : null);
    } catch (err) {
      setNote({ ok: false, text: err instanceof ApiError ? err.message : t('settings.saveFailed') });
    } finally {
      setBusy(false);
    }
  };
  const code = current.data?.code ?? null;
  return (
    <section className="card set-card">
      <Row icon="mail" k={t('security.phish')} sub={t('security.phish.sub')}>
        <span className="set-val num">{current.data ? code ?? t('security.phish.none') : <span className="set-shimmer" />}</span>
      </Row>
      <form
        className="set-line"
        onSubmit={(e) => {
          e.preventDefault();
          void save(draft.trim());
        }}
      >
        <input
          className="input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={t('security.phish.placeholder')}
          maxLength={20}
          autoComplete="off"
          spellCheck={false}
          aria-label={t('security.phish')}
          style={{ flex: 1, minWidth: 0 }}
        />
        <div className="set-ctl">
          <button type="submit" className="btn sm" disabled={busy || !draft.trim()}>{t('security.phish.save')}</button>
          {code && <button type="button" className="btn ghost sm" onClick={() => void save(null)} disabled={busy}>{t('security.phish.remove')}</button>}
        </div>
      </form>
      {note && (
        <div className={note.ok ? undefined : 'err'} role="status" style={{ margin: '0 18px 14px', ...(note.ok ? { color: 'var(--up)', fontSize: 13 } : {}) }}>
          {note.text}
        </div>
      )}
    </section>
  );
}

function Devices() {
  const { t } = useI18n();
  const { signOut } = useAuth();
  const qc = useQueryClient();
  const when = useWhen();
  const list = useQuery({ queryKey: ['sessions'], queryFn: api.sessions });
  const [busy, setBusy] = useState<string | null>(null);
  const out = async (id: string, current: boolean) => {
    if (current) return signOut();
    setBusy(id);
    try {
      await api.signOutSession(id);
      await qc.invalidateQueries({ queryKey: ['sessions'] });
      void qc.invalidateQueries({ queryKey: ['security-events'] });
    } finally {
      setBusy(null);
    }
  };
  return (
    <section className="card set-card">
      <div className="set-title"><span className="set-ico" aria-hidden><Icon name="server" size={17} /></span><div><div className="t">{t('security.devices')}</div><div className="s">{t('security.devices.sub')}</div></div></div>
      {list.isError && !list.data ? (
        <LoadError error={list.error} onRetry={() => list.refetch()} />
      ) : !list.data ? (
        <Skel h={120} />
      ) : (
        list.data.sessions.map((s) => {
          const place = when.place(s.country);
          return (
            <div key={s.id} className="set-line">
              <span className="set-ico" aria-hidden><Icon name={s.current ? 'check' : 'globe'} size={17} /></span>
              <div className="col">
                <div className="t">{s.device ?? t('security.devices.unknown')}{place ? ` · ${place}` : ''}{s.current && <span className="set-chip" style={{ marginLeft: 8 }}>{t('security.devices.this')}</span>}</div>
                <div className="s">{t('security.devices.meta', { signedIn: when.time(s.signedInAt), active: when.time(s.lastActiveAt) })}</div>
              </div>
              <div className="set-ctl">
                <button className="btn ghost sm" onClick={() => void out(s.id, s.current)} disabled={busy === s.id}>{t('security.devices.signout')}</button>
              </div>
            </div>
          );
        })
      )}
    </section>
  );
}

function eventLabel(t: (k: Key) => string, e: SecurityEvent): string {
  const key = `security.event.${e.kind}` as Key;
  const label = e.kind in EVENT_ICONS ? t(key) : t('security.event.other');
  return e.detail ? `${label}: ${e.detail}` : label;
}

function Activity() {
  const { t } = useI18n();
  const when = useWhen();
  const log = useInfiniteQuery({
    queryKey: ['security-events'],
    queryFn: ({ pageParam }) => api.securityEvents(pageParam ?? undefined),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next,
  });
  const events = log.data?.pages.flatMap((p) => p.events) ?? [];
  return (
    <section className="card set-card">
      <div className="set-title"><span className="set-ico" aria-hidden><Icon name="activity" size={17} /></span><div><div className="t">{t('security.activity')}</div><div className="s">{t('security.activity.sub')}</div></div></div>
      {log.isError && !log.data ? (
        <LoadError error={log.error} onRetry={() => log.refetch()} />
      ) : !log.data ? (
        <Skel h={160} />
      ) : events.length === 0 ? (
        <div className="set-line"><div className="s">{t('security.activity.empty')}</div></div>
      ) : (
        <>
          {events.map((e) => {
            const place = when.place(e.country);
            return (
              <div key={e.id} className="set-line">
                <span className="set-ico" aria-hidden><Icon name={EVENT_ICONS[e.kind] ?? 'shield'} size={17} /></span>
                <div className="col">
                  <div className="t">{eventLabel(t, e)}</div>
                  <div className="s">{[when.time(e.createdAt), e.device, place].filter(Boolean).join(' · ')}</div>
                </div>
              </div>
            );
          })}
          {log.hasNextPage && (
            <div className="set-line">
              <button className="btn ghost sm" onClick={() => void log.fetchNextPage()} disabled={log.isFetchingNextPage}>{t('security.activity.more')}</button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
