'use client';

/**
 * The rest of sign-up once the passkey is made: confirm an email with a code, then pick a username, a
 * profile picture and the country you live in. Shown instead of the app until the profile is saved.
 */
import { useEffect, useMemo, useState } from 'react';

import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { avatarIds, avatarSvg, type AvatarId } from '@/lib/avatarArt';
import { browserCountry, countries, isRestricted } from '@/lib/countries';
import { useT } from '@/lib/i18n';

const HANDLE = /^[a-z0-9_]{3,15}$/;

function Steps({ at }: { at: 1 | 2 }) {
  // Passkey (done), email, profile.
  return (
    <div className="su-steps" aria-hidden>
      {[0, 1, 2].map((i) => (
        <span key={i} className={i < at ? 'done' : i === at ? 'on' : ''} />
      ))}
    </div>
  );
}

function EmailStep({ onDone }: { onDone: (proof: string) => void }) {
  const t = useT();
  const { signOut } = useAuth();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (busy || !email.includes('@')) return;
    setBusy(true);
    setError(null);
    try {
      await api.sendEmailCode(email);
      setSentTo(email.trim());
      setCode('');
    } catch (err) {
      setError(err instanceof Error ? err.message : t('signup.failed'));
    } finally {
      setBusy(false);
    }
  };

  const verify = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (busy || !sentTo || !/^\d{6}$/.test(code)) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.verifyEmailCode(sentTo, code);
      if (r.existing) throw new Error(t('signup.emailTaken'));
      onDone(r.proof);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('signup.failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Steps at={1} />
      <div className="si-title">{sentTo ? t('signup.codeTitle') : t('signup.emailTitle')}</div>
      <p className="su-sub">{sentTo ? t('signup.sentTo', { email: sentTo }) : t('signup.emailBody')}</p>
      {!sentTo ? (
        <form className="su-form" onSubmit={send}>
          <input
            className="input"
            type="email"
            autoComplete="email"
            autoFocus
            placeholder="you@email.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <button className="btn si-create" disabled={busy || !email.includes('@')}>
            {busy ? t('signup.sending') : t('signup.sendCode')}
          </button>
        </form>
      ) : (
        <form className="su-form" onSubmit={verify}>
          <input
            className="input su-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            maxLength={6}
            placeholder="000000"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
          />
          <button className="btn si-create" disabled={busy || code.length !== 6}>
            {busy ? t('signup.checking') : t('signup.confirm')}
          </button>
          <button type="button" className="su-link" onClick={() => setSentTo(null)} disabled={busy}>
            {t('signup.changeEmail')}
          </button>
        </form>
      )}
      {error && <div className="err">{error}</div>}
      <button type="button" className="su-link su-out" onClick={signOut}>{t('signup.cancel')}</button>
    </>
  );
}

function useHandleStatus(handle: string) {
  const [status, setStatus] = useState<'empty' | 'short' | 'checking' | 'available' | 'taken' | 'unknown'>('empty');
  useEffect(() => {
    if (!handle) return setStatus('empty');
    if (!HANDLE.test(handle)) return setStatus('short');
    setStatus('checking');
    const ctl = new AbortController();
    const timer = setTimeout(() => {
      api
        .handleStatus(handle, ctl.signal)
        .then((r) => setStatus(r.valid && r.available ? 'available' : 'taken'))
        .catch(() => !ctl.signal.aborted && setStatus('unknown'));
    }, 300);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [handle]);
  return status;
}

function ProfileStep({ proof }: { proof: string }) {
  const t = useT();
  const { profileSaved } = useAuth();
  const [avatar, setAvatar] = useState<AvatarId>(avatarIds[0]!);
  const [handle, setHandle] = useState('');
  const [country, setCountry] = useState(() => browserCountry()?.code ?? '');
  const [notUs, setNotUs] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const status = useHandleStatus(handle);
  const art = useMemo(() => Object.fromEntries(avatarIds.map((id) => [id, avatarSvg(id)])) as Record<AvatarId, string>, []);

  const restricted = country ? isRestricted(country) : false;
  const ready = (status === 'available' || status === 'unknown') && !!country && !restricted && notUs;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      profileSaved(await api.saveProfile({ handle, avatar, country, emailProof: proof, notUsPerson: true }));
    } catch (err) {
      if (err instanceof ApiError && err.code === 'handle_taken') setError(t('signup.handleJustTaken'));
      else setError(err instanceof Error ? err.message : t('signup.failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save}>
      <Steps at={2} />
      <div className="si-title">{t('signup.profileTitle')}</div>
      <p className="su-sub">{t('signup.profileBody')}</p>

      <div className="su-avatars" role="radiogroup" aria-label={t('signup.avatar')}>
        {avatarIds.map((id) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={avatar === id}
            aria-label={id}
            className={`su-avatar ${avatar === id ? 'on' : ''}`}
            onClick={() => setAvatar(id)}
            dangerouslySetInnerHTML={{ __html: art[id] }}
          />
        ))}
      </div>

      <label className="field su-field">
        {t('signup.username')}
        <div className="su-handle">
          <span>@</span>
          <input
            className="input"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="username"
            maxLength={15}
            value={handle}
            onChange={(e) => setHandle(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
          />
        </div>
        <small className={`su-hint ${status}`}>
          {status === 'short' && t('signup.handleShort')}
          {status === 'checking' && '…'}
          {status === 'available' && t('signup.handleAvailable')}
          {status === 'taken' && t('signup.handleTaken')}
        </small>
      </label>

      <label className="field su-field">
        {t('signup.country')}
        <select className="input" value={country} onChange={(e) => { setCountry(e.target.value); setNotUs(false); }}>
          <option value="">{t('signup.chooseCountry')}</option>
          {countries.map((c) => (
            <option key={c.code} value={c.code}>{c.name}</option>
          ))}
        </select>
        {restricted && <small className="su-hint taken">{t('signup.countryRestricted')}</small>}
      </label>

      <label className="su-check">
        <input type="checkbox" checked={notUs} onChange={(e) => setNotUs(e.target.checked)} />
        <span>{t('signup.notUsPerson')}</span>
      </label>

      <button className="btn si-create" disabled={!ready || busy}>{busy ? t('signup.saving') : t('signup.start')}</button>
      {error && <div className="err">{error}</div>}
    </form>
  );
}

/** Email, then profile. The passkey step happened in the sign-in card. */
export function FinishSignUp() {
  const [proof, setProof] = useState<string | null>(null);
  return <div className="si-card su-card">{proof ? <ProfileStep proof={proof} /> : <EmailStep onDone={setProof} />}</div>;
}
