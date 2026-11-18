'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { useQuery } from '@tanstack/react-query';

import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { short } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { marked } from '@/components/ui';
import { Mark } from '@/components/Mark';
import { oauthRedirect } from '@/lib/safeUrl';

/**
 * Where an AI app sends you to link your Stokd account (the OAuth approval step). Sign in with your
 * passkey, see which app is asking and what it will be able to do, then approve or cancel.
 */
function Connect() {
  const q = useSearchParams();
  const t = useT();
  const clientId = q.get('client_id') ?? '';
  const redirectUri = q.get('redirect_uri') ?? '';
  const challenge = q.get('code_challenge') ?? '';
  const state = q.get('state') ?? undefined;
  const { status, address, user, signIn, signingIn, error: signInError } = useAuth();
  const client = useQuery({
    queryKey: ['oauth-client', clientId, redirectUri],
    queryFn: () => api.oauthClient(clientId, redirectUri),
    enabled: !!clientId && !!redirectUri,
    retry: false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const approve = async () => {
    setBusy(true);
    setError(null);
    try {
      const { redirect } = await api.oauthApprove({ client_id: clientId, redirect_uri: redirectUri, code_challenge: challenge, state });
      // Only back to the client's own redirect URI, never to wherever a response or a link says.
      const to = oauthRedirect(redirect, redirectUri);
      if (!to) throw new Error(t('connect.failed'));
      window.location.href = to;
    } catch (e) {
      setError(e instanceof Error ? e.message : t('connect.failed'));
      setBusy(false);
    }
  };

  const cancel = () => {
    // redirect_uri comes from the address bar: only follow it once the server has matched it to this client.
    if (!client.data) return;
    const safe = oauthRedirect(redirectUri, redirectUri);
    if (!safe) return;
    const url = new URL(safe);
    url.searchParams.set('error', 'access_denied');
    if (state) url.searchParams.set('state', state);
    window.location.href = url.toString();
  };

  const name = client.data?.name ?? t('connect.defaultName');
  const broken = !clientId || !redirectUri || !challenge || client.isError;

  return (
    <main className="cx">
      <Link href="/" className="cx-brand"><Mark />Stokd</Link>
      <div className="cx-card">
        {broken ? (
          <>
            <div className="eyebrow">{t('connect.eyebrow')}</div>
            <h1>{t('connect.expired.title')}</h1>
            <p className="cx-p">{client.error instanceof Error ? client.error.message : t('connect.expired.body')}</p>
          </>
        ) : (
          <>
            <div className="eyebrow">{t('connect.eyebrowAgent')}</div>
            <h1>{marked(t('connect.title', { name }), (w) => <span>{w}</span>)}</h1>
            <ul className="cx-list">
              <li>{t('connect.can.lookup')}</li>
              <li>{t('connect.can.portfolio')}</li>
              <li>{t('connect.can.buy')}</li>
            </ul>
            <p className="cx-note">{t('connect.note')}</p>
            {status === 'in' ? (
              <>
                <div className="cx-who">{t('connect.signedInAs', { name: user?.handle ? `@${user.handle}` : short(address ?? '') })}</div>
                <div className="cx-actions">
                  <button className="btn" onClick={approve} disabled={busy || client.isLoading}>{busy ? t('connect.connecting') : t('connect.cta', { name })}</button>
                  <button className="btn ghost" onClick={cancel} disabled={busy || !client.data}>{t('common.cancel')}</button>
                </div>
              </>
            ) : (
              <div className="cx-actions">
                <button className="btn" onClick={signIn} disabled={signingIn || status === 'loading'}>{signingIn ? t('connect.waiting') : t('connect.signIn')}</button>
              </div>
            )}
            {(error || signInError) && <div className="err">{error ?? signInError}</div>}
            {client.data && <div className="cx-foot">{t('connect.goBack', { host: client.data.redirectHost })}</div>}
          </>
        )}
      </div>
    </main>
  );
}

export default function ConnectPage() {
  return (
    <Suspense fallback={<main className="cx" />}>
      <Connect />
    </Suspense>
  );
}
