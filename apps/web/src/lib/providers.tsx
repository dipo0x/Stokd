'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { AuthProvider } from './auth';
import { I18nProvider } from './i18n';
import { persistQueries, restoreQueries } from './queryCache';

export function Providers({ children }: { children: ReactNode }) {
  // gcTime of a day: answers with no page showing them stay in memory (and in the browser's saved copy) for next time.
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 20_000, gcTime: 24 * 60 * 60 * 1000, refetchOnWindowFocus: true, retry: 1 } } }));
  // The saved copy goes in after the first paint (the server render has no localStorage, so doing it during render
  // would not match). Pages show it the moment it lands, and refresh it from the network underneath.
  useEffect(() => {
    restoreQueries(client);
    return persistQueries(client);
  }, [client]);
  return (
    <QueryClientProvider client={client}>
      <I18nProvider>
        <AuthProvider>{children}</AuthProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}
