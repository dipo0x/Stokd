'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, ApiError, bumpSessionEpoch, dropLegacyTokens, SESSION_ENDED, type Session, type User } from './api';
import { isPasskeyCancel, signInWithPasskey } from './passkey';
import { setSignInMethod, signInMethod, walletProvider, type SignInMethod } from './wallet';
import { clearSavedQueries } from './queryCache';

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
  /** A session the phone approved by scanning the QR. */
  adoptSession: (res: Session & { token?: string }, method: SignInMethod) => void;
  signOut: () => void;
  /** Swap in the saved profile after the person edits it (picture, handle, country). */
  setProfile: (user: User) => void;
};

const Ctx = createContext<State | null>(null);
const ADDRESS_KEY = 'stokd:address';
/** The signed-in wallet's profile as last seen ({ address, user }), so a reload opens the app at once instead of waiting on the API. */
const USER_KEY = 'stokd:user';

function savedUser(address: string): { user: User | null } | null {
  try {
    const kept = JSON.parse(localStorage.getItem(USER_KEY) ?? 'null') as { address: string; user: User | null } | null;
    return kept && kept.address === address ? { user: kept.user } : null;
  } catch {
    return null;
  }
}


export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<State['status']>('loading');
  const [address, setAddress] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [method, setMethod] = useState<SignInMethod>('wallet');
  const qc = useQueryClient();

  /** Drops every trace of the session in this browser: saved address, cached personal data (the API clears the cookies). */
  const forget = useCallback(() => {
    dropLegacyTokens();
    bumpSessionEpoch();
    try {
      localStorage.removeItem(ADDRESS_KEY);
      localStorage.removeItem(USER_KEY);
      localStorage.removeItem('stokd:balance');
    } catch {}
    qc.clear();
    clearSavedQueries();
    setSignInMethod(null);
    setAddress(null);
    setUser(null);
    setStatus('out');
  }, [qc]);

  // Any request the API answers 401 ends the session here too (another tab signed out, the token expired).
  useEffect(() => {
    // Signing out in another tab removes the remembered address; follow it.
    const onStorage = (e: StorageEvent) => {
      if (e.key === ADDRESS_KEY && e.newValue === null) forget();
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
    // Older builds kept the session token in localStorage. The session is an HttpOnly cookie now: delete it.
    dropLegacyTokens();
    (async () => {
      // The session itself is an HttpOnly cookie this code can't see. The remembered address says whether this
      // browser signed in at all: without it, there's nothing to check.
      let remembered: string | null = null;
      try {
        remembered = localStorage.getItem(ADDRESS_KEY);
      } catch {}
      if (!remembered) return setStatus('out');
      // Seen this wallet and its profile before: open the app now, from what this browser remembers, and check the
      // session underneath.
      const kept = remembered ? savedUser(remembered) : null;
      if (remembered && kept) {
        setAddress(remembered);
        setUser(kept.user);
        setStatus('in');
      }
      try {
        const r = await api.refresh();
        setAddress(r.address);
        setUser(await api.me().catch(() => (kept ? kept.user : null)));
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

  // Remember the profile for the next visit, once the session is settled.
  useEffect(() => {
    if (status !== 'in' || !address) return;
    try {
      localStorage.setItem(USER_KEY, JSON.stringify({ address, user }));
    } catch {}
  }, [status, address, user]);

  const adoptSession = useCallback((res: Session & { token?: string }, how: SignInMethod) => {
    // The API set the session cookies on the sign-in response; there is no token here to keep.
    bumpSessionEpoch();
    try {
      localStorage.setItem(ADDRESS_KEY, res.address);
    } catch {}
    setSignInMethod(how);
    setMethod(how);
    setAddress(res.address);
    setUser(res.user);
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

  const signOut = useCallback(() => {
    // Ask the server to end this session and clear its cookies. Best effort: request() reads what it sends
    // before its first await, so forgetting the session right after is fine; a failure (offline) is ignored.
    void api.logout().catch(() => {});
    const how = signInMethod();
    forget();
    // Also end the wallet's connection to this site, so the next sign-in asks again. Best effort.
    if (how === 'wallet') {
      walletProvider()
        .then((p) => (p as { disconnect?: () => Promise<void> }).disconnect?.())
        .catch(() => {});
    }
  }, [forget]);

  return <Ctx.Provider value={{ status, address, user, error, signingIn, method, signIn, signInPasskey, adoptSession, signOut, setProfile: setUser }}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error('AuthProvider missing');
  return v;
}
