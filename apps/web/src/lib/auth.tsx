'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, ApiError, getToken, SESSION_ENDED, setToken, type Session, type User } from './api';
import { createPasskeyAccount, isPasskeyCancel, signInWithPasskey } from './passkey';
import { setSignInMethod, signInMethod, walletProvider, type SignInMethod } from './wallet';

type State = {
  status: 'loading' | 'out' | 'in';
  address: string | null;
  user: User | null;
  error: string | null;
  signingIn: boolean;
  /** How this browser signed in. Only a browser wallet can sign trades here; the others approve them on the phone. */
  method: SignInMethod;
  /** Browser wallet (Base Account). */
  signIn: () => Promise<void>;
  /** The passkey the iPhone app made (iCloud Keychain, or the phone over the browser's QR). */
  signInPasskey: () => Promise<void>;
  /** New account: the browser makes a passkey, which becomes the account's wallet. Email and profile follow. */
  signUpPasskey: () => Promise<void>;
  /** Signed in, but the account has no profile yet: the email and profile steps come before the app. */
  needsProfile: boolean;
  /** The profile was just saved. */
  profileSaved: (user: User) => void;
  /** A session the phone approved by scanning the QR. */
  adoptSession: (res: Session & { token: string }, method: SignInMethod) => void;
  signOut: () => void;
};

const Ctx = createContext<State | null>(null);
const ADDRESS_KEY = 'stokd:address';


export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<State['status']>('loading');
  const [address, setAddress] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [method, setMethod] = useState<SignInMethod>('wallet');
  const [needsProfile, setNeedsProfile] = useState(false);
  const qc = useQueryClient();

  /** Drops every trace of the session in this browser: token, saved address, cached personal data. */
  const forget = useCallback(() => {
    setToken(null);
    try {
      localStorage.removeItem(ADDRESS_KEY);
      localStorage.removeItem('stokd:balance');
    } catch {}
    qc.clear();
    setSignInMethod(null);
    setNeedsProfile(false);
    setAddress(null);
    setUser(null);
    setStatus('out');
  }, [qc]);

  // Any request the API answers 401 ends the session here too (another tab signed out, the token expired).
  useEffect(() => {
    // Signing out in another tab removes the shared token; follow it.
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'stokd:token' && e.newValue === null) forget();
    };
    window.addEventListener(SESSION_ENDED, forget);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(SESSION_ENDED, forget);
      window.removeEventListener('storage', onStorage);
    };
  }, [forget]);

  useEffect(() => {
    setMethod(signInMethod());
    (async () => {
      if (!getToken()) return setStatus('out');
      try {
        const r = await api.refresh();
        setToken(r.token);
        setAddress(r.address);
        setUser(
          await api.me().catch((err) => {
            // Only "no profile" means sign-up isn't finished; any other failure just leaves the profile unknown.
            if (err instanceof ApiError && err.code === 'no_profile') setNeedsProfile(true);
            return null;
          }),
        );
        setStatus('in');
      } catch (err) {
        // Only a real rejection ends the session. A dropped connection, a rate limit or a server
        // hiccup must not sign anyone out: keep the saved session and carry on.
        if (err instanceof ApiError && err.status === 401) return forget();
        let saved: string | null = null;
        try {
          saved = localStorage.getItem(ADDRESS_KEY);
        } catch {}
        setAddress(saved);
        setStatus('in');
      }
    })();
  }, []);

  const adoptSession = useCallback((res: Session & { token: string }, how: SignInMethod) => {
    setToken(res.token);
    try {
      localStorage.setItem(ADDRESS_KEY, res.address);
    } catch {}
    setSignInMethod(how);
    setMethod(how);
    setAddress(res.address);
    setUser(res.user);
    setNeedsProfile(!res.user?.handle);
    setError(null);
    setStatus('in');
  }, []);

  const signIn = useCallback(async () => {
    setError(null);
    setSigningIn(true);
    try {
      const provider = await walletProvider();
      const accounts = (await provider.request({ method: 'eth_requestAccounts' })) as string[];
      const account = accounts[0];
      if (!account) throw new Error('No account was shared');
      const { message } = await api.nonceMessage(account);
      const signature = (await provider.request({ method: 'personal_sign', params: [message, account] })) as string;
      adoptSession(await api.verify(message, signature), 'wallet');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sign-in failed');
    } finally {
      setSigningIn(false);
    }
  }, [adoptSession]);

  const signInPasskey = useCallback(async () => {
    setError(null);
    setSigningIn(true);
    try {
      adoptSession(await signInWithPasskey(), 'passkey');
    } catch (e) {
      if (!isPasskeyCancel(e)) setError(e instanceof Error ? e.message : 'Sign-in failed');
    } finally {
      setSigningIn(false);
    }
  }, [adoptSession]);

  const signUpPasskey = useCallback(async () => {
    setError(null);
    setSigningIn(true);
    try {
      adoptSession(await createPasskeyAccount(), 'passkey');
    } catch (e) {
      if (!isPasskeyCancel(e)) setError(e instanceof Error ? e.message : 'Couldn’t make your passkey');
    } finally {
      setSigningIn(false);
    }
  }, [adoptSession]);

  const profileSaved = useCallback((saved: User) => {
    setUser(saved);
    setNeedsProfile(false);
  }, []);

  const signOut = useCallback(() => {
    // Ask the server to end the session everywhere. Best effort: request() reads the token before its
    // first await, so forgetting it right after still sends it; a failure (offline) is ignored.
    if (getToken()) void api.logout().catch(() => {});
    const how = signInMethod();
    forget();
    // Also end the wallet's connection to this site, so the next sign-in asks again. Best effort.
    if (how === 'wallet') {
      walletProvider()
        .then((p) => (p as { disconnect?: () => Promise<void> }).disconnect?.())
        .catch(() => {});
    }
  }, [forget]);

  return <Ctx.Provider value={{ status, address, user, error, signingIn, method, signIn, signInPasskey, signUpPasskey, needsProfile, profileSaved, adoptSession, signOut }}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error('AuthProvider missing');
  return v;
}
