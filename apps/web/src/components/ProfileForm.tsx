'use client';

import './residence.css';

import { useEffect, useState } from 'react';

import { UserAvatar } from '@/components/UserAvatar';
import { ApiError, api, type User } from '@/lib/api';
import { AvatarPicker } from '@/components/AvatarPicker';
import { avatarIds, avatars, type AvatarId } from '@/lib/avatarArt';
import { useAuth } from '@/lib/auth';
import { browserCountry, cachedCountry, countries, detectCountry, isRestricted } from '@/lib/countries';
import { useT, type Key } from '@/lib/i18n';

const HANDLE = /^[a-z0-9_]{3,15}$/;
/** The face a new profile starts on, the same as the app's onboarding. */
const DEFAULT_AVATAR: AvatarId = 'pfp-04';
const isAvatarId = (v: string | null | undefined): v is AvatarId => Boolean(v && (avatarIds as string[]).includes(v));
type HandleState = 'empty' | 'short' | 'checking' | 'available' | 'taken' | 'unknown';

/** Debounced check against GET /v1/handles/:handle. Your own current handle always counts as available. */
function useHandleState(handle: string, own: string | null | undefined): HandleState {
  const [answer, setAnswer] = useState<{ handle: string; state: HandleState } | null>(null);
  const local: HandleState | null = !handle ? 'empty' : !HANDLE.test(handle) ? 'short' : handle === own ? 'available' : null;
  useEffect(() => {
    if (local) return;
    const c = new AbortController();
    const timer = window.setTimeout(() => {
      api
        .handleFree(handle, c.signal)
        .then((r) => setAnswer({ handle, state: r.available ? 'available' : 'taken' }))
        .catch((err) => !(err instanceof DOMException) && setAnswer({ handle, state: 'unknown' }));
    }, 350);
    return () => {
      window.clearTimeout(timer);
      c.abort();
    };
  }, [handle, local]);
  return local ?? (answer?.handle === handle ? answer.state : 'checking');
}

/**
 * The profile, the same as the app's onboarding: a picture from the Stokd set, an @handle, the country you live
 * in and the not-a-US-person confirmation. A brand-new account (no email yet) also confirms an email with a code,
 * which the server requires before it creates the profile.
 */
export function ProfileForm({ onSaved }: { onSaved?: (u: User) => void }) {
  const t = useT();
  const { user, setProfile } = useAuth();
  const [avatar, setAvatar] = useState<AvatarId>(isAvatarId(user?.avatar) ? user.avatar : DEFAULT_AVATAR);
  const [choosing, setChoosing] = useState(false);
  const [handle, setHandle] = useState(user?.handle ?? '');
  const [country, setCountry] = useState(user?.country ?? cachedCountry()?.code ?? browserCountry()?.code ?? '');
  const [countryTouched, setCountryTouched] = useState(false);
  // No saved country: guess from the connection (like the app), unless the person already picked one.
  useEffect(() => {
    if (user?.country || countryTouched) return;
    let cancelled = false;
    void detectCountry().then((found) => {
      if (!cancelled && found) setCountry(found.code);
    });
    return () => {
      cancelled = true;
    };
  }, [user?.country, countryTouched]);
  const [notUs, setNotUs] = useState(false);
  // New accounts confirm an email first. Also switched on if the server says one is still needed.
  const [needEmail, setNeedEmail] = useState(!user);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [proof, setProof] = useState<string | null>(null);
  // Is this email free for this wallet? Asked as it is typed, so a taken address is turned away before any code is sent.
  const [taken, setTaken] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  // Which job is running, so only a real save says "Saving…" (sending or checking the email code does not).
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const value = email.trim().toLowerCase();
    if (!needEmail || proof || !/\S+@\S+\.\S+/.test(value)) {
      setChecking(false);
      return;
    }
    setChecking(true);
    const c = new AbortController();
    const timer = window.setTimeout(() => {
      api
        .emailCheck(value, c.signal)
        .then((r) => {
          setTaken(r.available ? null : value);
          setChecking(false);
        })
        // The check is a courtesy: if it can't be asked, sending still works and the server has the final say.
        .catch((err) => !(err instanceof DOMException) && setChecking(false));
    }, 450);
    return () => {
      window.clearTimeout(timer);
      c.abort();
    };
  }, [email, needEmail, proof]);
  const emailTaken = taken !== null && taken === email.trim().toLowerCase();

  const state = useHandleState(handle, user?.handle);
  const restricted = country ? isRestricted(country) : false;
  const emailDone = !needEmail || !!proof;
  const ready = (state === 'available' || state === 'unknown') && !!country && !restricted && notUs && emailDone && !busy;

  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await job();
    } catch (err) {
      setError(err instanceof ApiError || err instanceof Error ? err.message : t('profile.failed'));
    } finally {
      setBusy(false);
    }
  };

  const sendCode = () => run(async () => {
    await api.emailSend(email.trim());
    setCodeSent(true);
  });
  const checkCode = () => run(async () => {
    const r = await api.emailVerify(email.trim(), code.trim());
    setProof(r.proof);
  });
  const save = () => run(async () => {
    setSaving(true);
    try {
      const saved = await api.saveProfile({ handle, avatar, country, notUsPerson: true, source: 'web', ...(proof ? { emailProof: proof } : {}) });
      setProfile(saved);
      onSaved?.(saved);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'email_required') {
        setNeedEmail(true);
        throw new Error(t('profile.emailNeeded'));
      }
      if (err instanceof ApiError && err.code === 'handle_taken') throw new Error(t('profile.handleTaken'));
      if (err instanceof ApiError && err.code === 'email_taken') throw new Error(t('profile.emailTaken'));
      throw err;
    } finally {
      setSaving(false);
    }
  });

  const hint =
    state === 'short' ? t('profile.handleShort') : state === 'taken' ? t('profile.handleTaken') : state === 'available' ? t('profile.handleFree') : state === 'checking' ? t('profile.handleChecking') : t('profile.handleRules');

  return (
    <form
      className="pf"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) void save();
      }}
    >
      {/* The current pick, big, with a "Change" pill (as in the app). It pops whenever a new face is set. */}
      <button type="button" className="pf-pick" onClick={() => setChoosing(true)} aria-label={`${t('profile.picture')}: ${t(avatars[avatar].name as Key)}. ${t('profile.change')}`}>
        <span key={avatar} className="pf-pick-face"><UserAvatar avatar={avatar} name="" size={104} /></span>
        <span className="pf-pick-pill">{t('profile.change')}</span>
      </button>
      {choosing && <AvatarPicker selected={avatar} onSelect={setAvatar} onClose={() => setChoosing(false)} />}

      <label className="pf-field">
        <span className="pf-label">{t('profile.handle')}</span>
        <div className="wd-input">
          <i>@</i>
          <input
            value={handle}
            onChange={(e) => setHandle(e.target.value.toLowerCase().replace(/^@/, '').replace(/[^a-z0-9_]/g, '').slice(0, 15))}
            placeholder={t('profile.handlePlaceholder')}
            autoComplete="off"
            spellCheck={false}
          />
        </div>
        <small className={state === 'taken' || state === 'short' ? 'bad' : state === 'available' ? 'good' : ''}>{hint}</small>
      </label>

      <label className="pf-field">
        <span className="pf-label">{t('residence.country')}</span>
        <select className="input" value={country} onChange={(e) => { setCountry(e.target.value); setCountryTouched(true); setNotUs(false); }}>
          <option value="" disabled>{t('residence.choose')}</option>
          {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
        </select>
        {restricted && <small className="bad">{t('residence.countryBlocked')}</small>}
      </label>

      <label className="res-check">
        <input type="checkbox" checked={notUs} onChange={(e) => setNotUs(e.target.checked)} disabled={restricted || !country} />
        <span>{t('residence.confirm')}</span>
      </label>

      {needEmail && (
        <div className="pf-field">
          <span className="pf-label">{t('profile.email')}</span>
          {proof ? (
            <small className="good">{t('profile.emailConfirmed', { email: email.trim() })}</small>
          ) : (
            <>
              <div className="wd-input">
                <input type="email" value={email} onChange={(e) => { setEmail(e.target.value); setCodeSent(false); }} placeholder="you@example.com" autoComplete="email" />
                <button type="button" className="wd-max" disabled={busy || checking || emailTaken || !/\S+@\S+\.\S+/.test(email)} onClick={sendCode}>
                  {codeSent ? t('profile.resend') : t('profile.sendCode')}
                </button>
              </div>
              {codeSent && (
                <div className="wd-input">
                  <input inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder={t('profile.codePlaceholder')} autoComplete="one-time-code" />
                  <button type="button" className="wd-max" disabled={busy || code.length !== 6} onClick={checkCode}>{t('profile.confirmCode')}</button>
                </div>
              )}
              {emailTaken ? (
                <small className="bad">{t('profile.emailTaken')}</small>
              ) : (
                <small>{codeSent ? t('profile.codeSent', { email: email.trim() }) : t('profile.emailWhy')}</small>
              )}
            </>
          )}
        </div>
      )}

      {error && <div className="err" style={{ marginTop: 0 }}>{error}</div>}
      <button type="submit" className="btn pf-save" disabled={!ready}>{saving ? t('profile.saving') : user ? t('profile.save') : t('profile.create')}</button>
    </form>
  );
}
