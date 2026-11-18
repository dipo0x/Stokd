'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, ApiError, getToken, setToken, type User } from './api';
import { walletProvider } from './wallet';

type State = {
  status: 'loading' | 'out' | 'in';
  address: string | null;
  user: User | null;
  error: string | null;
  signingIn: boolean;
  signIn: () => Promise<void>;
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

  useEffect(() => {
    (async () => {
      if (!getToken()) return setStatus('out');
      try {
        const r = await api.refresh();
        setToken(r.token);
        setAddress(r.address);
        setUser(await api.me().catch(() => null));
        setStatus('in');
      } catch (err) {
        // Only a real rejection ends the session. A dropped connection, a rate limit or a server
        // hiccup must not sign anyone out: keep the saved session and carry on.
        if (err instanceof ApiError && err.status === 401) {
          setToken(null);
          setStatus('out');
          return;
        }
        let saved: string | null = null;
        try {
          saved = localStorage.getItem(ADDRESS_KEY);
        } catch {}
        setAddress(saved);
        setStatus('in');
      }
    })();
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
      const res = await api.verify(message, signature);
      setToken(res.token);
      try {
        localStorage.setItem(ADDRESS_KEY, res.address);
      } catch {}
      setAddress(res.address);
      setUser(res.user);
      setStatus('in');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sign-in failed');
    } finally {
      setSigningIn(false);
    }
  }, []);

  const signOut = useCallback(() => {
    setToken(null);
    setAddress(null);
    setUser(null);
    setStatus('out');
  }, []);

  return <Ctx.Provider value={{ status, address, user, error, signingIn, signIn, signOut }}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error('AuthProvider missing');
  return v;
}
