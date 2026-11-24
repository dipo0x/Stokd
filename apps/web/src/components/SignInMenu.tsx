'use client';

/**
 * Every way into Stokd on the web, in one card:
 *
 *   Passkey            the passkey the iPhone app made (iCloud Keychain, or the phone through the browser's QR)
 *   Stokd on iPhone    scan a QR with the phone that's signed in, approve with Face ID
 *   Browser wallet     a Base Account in this browser
 *   Create an account  a new passkey, which is the account's wallet; then email and profile (FinishSignUp)
 *
 * The first two are the account that lives in the app: trades from it are approved on the phone.
 */
import QRCode from 'qrcode';
import { useEffect, useRef, useState } from 'react';

import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { passkeysAvailable } from '@/lib/passkey';

const POLL_MS = 2000;

function Glyph({ name }: { name: 'passkey' | 'wallet' | 'qr' | 'next' | 'back' }) {
  const d = {
    passkey: 'M8 3H6a3 3 0 0 0-3 3v2M16 3h2a3 3 0 0 1 3 3v2M8 21H6a3 3 0 0 1-3-3v-2M16 21h2a3 3 0 0 0 3-3v-2M9 9v1.5M15 9v1.5M12 9v4h-1M9.5 16a4 4 0 0 0 5 0',
    wallet: 'M4 7.5A2.5 2.5 0 0 1 6.5 5h11A2.5 2.5 0 0 1 20 7.5v9a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5zM4 9.5h16M15.5 14h1.5',
    qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2.5v2.5H14zM17.5 17.5H20V20h-2.5zM14 18.5V20M18.5 14H20',
    next: 'M9 6l6 6-6 6',
    back: 'M15 6l-6 6 6 6',
  }[name];
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}

type Pairing = { id: string; secret: string; qr: string; expiresAt: number };

/** The QR for "Stokd on iPhone", and the wait for the phone to approve it. */
function PhonePairing({ onBack }: { onBack: () => void }) {
  const t = useT();
  const { adoptSession } = useAuth();
  const [pairing, setPairing] = useState<Pairing | null>(null);
  const [state, setState] = useState<'loading' | 'waiting' | 'expired' | 'declined' | 'error'>('loading');
  const [now, setNow] = useState(() => Date.now());
  const alive = useRef(true);

  const start = async () => {
    setState('loading');
    try {
      const p = await api.pairStart();
      const qr = await QRCode.toDataURL(p.link, { margin: 1, width: 440, errorCorrectionLevel: 'M', color: { dark: '#0c0b0a', light: '#ffffff' } });
      if (!alive.current) return;
      setPairing({ id: p.id, secret: p.secret, qr, expiresAt: new Date(p.expiresAt).getTime() });
      setState('waiting');
    } catch {
      if (alive.current) setState('error');
    }
  };

  useEffect(() => {
    alive.current = true;
    void start();
    return () => {
      alive.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Ask every couple of seconds whether the phone approved; stop when it did, declined or the code ran out.
  useEffect(() => {
    if (state !== 'waiting' || !pairing) return;
    const timer = setInterval(async () => {
      setNow(Date.now());
      if (Date.now() > pairing.expiresAt) return setState('expired');
      try {
        const r = await api.pairClaim(pairing.id, pairing.secret);
        if (!alive.current) return;
        if (r.status === 'approved') {
          clearInterval(timer);
          adoptSession(r, 'phone');
        } else if (r.status === 'declined') setState('declined');
        else if (r.status === 'expired') setState('expired');
      } catch {
        // A dropped poll is fine; the next one tries again.
      }
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [state, pairing, adoptSession]);

  const left = pairing ? Math.max(0, Math.ceil((pairing.expiresAt - now) / 1000)) : 0;
  const stale = state === 'expired' || state === 'declined' || state === 'error';

  return (
    <div className="si-phone">
      <button className="si-back" onClick={onBack} aria-label={t('signin.back')}><Glyph name="back" /></button>
      <div className="si-title">{t('signin.phone.title')}</div>
      <div className={`si-qr ${stale ? 'stale' : ''}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {pairing && <img src={pairing.qr} alt={t('signin.phone.qrAlt')} width={220} height={220} />}
        {state === 'loading' && <div className="skel si-qr-skel" />}
        {stale && (
          <button className="btn sm si-refresh" onClick={start}>{t('signin.phone.newCode')}</button>
        )}
      </div>
      <ol className="si-steps">
        <li>{t('signin.phone.step1')}</li>
        <li>{t('signin.phone.step2')}</li>
      </ol>
      <div className="si-status">
        {state === 'waiting' && <><span className="si-pulse" />{t('signin.phone.waiting', { s: left })}</>}
        {state === 'expired' && t('signin.phone.expired')}
        {state === 'declined' && t('signin.phone.declined')}
        {state === 'error' && t('signin.phone.error')}
      </div>
    </div>
  );
}

export function SignInMenu({ title }: { title?: string }) {
  const t = useT();
  const { signIn, signInPasskey, signUpPasskey, signingIn, error } = useAuth();
  const [view, setView] = useState<'menu' | 'phone'>('menu');
  const [passkeys, setPasskeys] = useState(false);
  useEffect(() => setPasskeys(passkeysAvailable()), []);

  if (view === 'phone') return <div className="si-card"><PhonePairing onBack={() => setView('menu')} /></div>;

  return (
    <div className="si-card">
      <div className="si-title">{title ?? t('signin.title')}</div>
      <div className="si-options">
        {passkeys && (
          <button className="si-opt" onClick={signInPasskey} disabled={signingIn}>
            <span className="si-ic"><Glyph name="passkey" /></span>
            <span className="si-txt">
              <b>{t('signin.passkey')}</b>
              <small>{t('signin.passkeySub')}</small>
            </span>
            <span className="si-go"><Glyph name="next" /></span>
          </button>
        )}
        <button className="si-opt" onClick={() => setView('phone')} disabled={signingIn}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <span className="si-ic app"><img src="/apple-icon.png" alt="" /></span>
          <span className="si-txt">
            <b>{t('signin.phone')}</b>
            <small>{t('signin.phoneSub')}</small>
          </span>
          <span className="si-go"><Glyph name="qr" /></span>
        </button>
        <button className="si-opt" onClick={signIn} disabled={signingIn}>
          <span className="si-ic wallet"><Glyph name="wallet" /></span>
          <span className="si-txt">
            <b>{t('signin.wallet')}</b>
            <small>{t('signin.walletSub')}</small>
          </span>
          <span className="si-go"><Glyph name="next" /></span>
        </button>
      </div>
      <div className="si-or"><span>{t('signin.or')}</span></div>
      {/* A new account starts with a passkey, which is its wallet; email and profile follow. Without passkeys
          here (another host, an old browser) the Base Account popup makes the account as before. */}
      <button className="btn si-create" onClick={passkeys ? signUpPasskey : signIn} disabled={signingIn}>
        {signingIn ? t('login.waiting') : t('signin.create')}
      </button>
      <p className="si-foot">{t(passkeys ? 'signin.createPasskeySub' : 'signin.createSub')}</p>
      {error && <div className="err">{error}</div>}
    </div>
  );
}
