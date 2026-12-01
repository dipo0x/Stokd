/**
 * Keeps the API answers this browser has seen (stocks, the ticker, squads, the calendar, charts, your portfolio…) in
 * localStorage, so every page paints straight away from the last answer and React Query refreshes it in the
 * background (it is older than staleTime, so mounting refetches). A slow connection then only delays the update,
 * never the page.
 *
 * Cleared on sign-out (auth.tsx), so one person's portfolio never shows for the next. Entries older than a week,
 * failed queries and very large answers are not kept, and the whole store stays under ~3.5 MB.
 */
import { hydrate, type QueryClient } from '@tanstack/react-query';

const STORE_KEY = 'stokd:qcache:v1';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_ENTRY = 400_000;
const MAX_TOTAL = 3_500_000;
/** Answers that must always come from the server, never a saved copy. Admin answers hold other people's emails: never kept. */
const SKIP = new Set(['oauth-client', 'admin']);

type Entry = { key: readonly unknown[]; hash: string; data: unknown; at: number };

function read(): Entry[] {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    return raw ? (JSON.parse(raw) as Entry[]) : [];
  } catch {
    return [];
  }
}

/** Puts the saved answers into the client. Anything newer already in it wins (hydrate keeps the fresher one). */
export function restoreQueries(client: QueryClient) {
  const now = Date.now();
  const entries = read().filter((e) => now - e.at < MAX_AGE_MS);
  if (!entries.length) return;
  hydrate(client, {
    mutations: [],
    queries: entries.map((e) => ({
      queryKey: e.key as unknown[],
      queryHash: e.hash,
      dehydratedAt: e.at,
      state: {
        data: e.data,
        dataUpdateCount: 1,
        dataUpdatedAt: e.at,
        error: null,
        errorUpdateCount: 0,
        errorUpdatedAt: 0,
        fetchFailureCount: 0,
        fetchFailureReason: null,
        fetchMeta: null,
        isInvalidated: false,
        status: 'success',
        fetchStatus: 'idle',
      },
    })),
  });
}

function save(client: QueryClient) {
  const now = Date.now();
  const entries: { entry: Entry; size: number }[] = [];
  for (const q of client.getQueryCache().getAll()) {
    const s = q.state;
    if (s.status !== 'success' || s.data === undefined || now - s.dataUpdatedAt > MAX_AGE_MS) continue;
    if (SKIP.has(String(q.queryKey[0]))) continue;
    try {
      const entry: Entry = { key: q.queryKey, hash: q.queryHash, data: s.data, at: s.dataUpdatedAt };
      const size = JSON.stringify(entry).length;
      if (size <= MAX_ENTRY) entries.push({ entry, size });
    } catch {
      // Not JSON-able (a bigint, say): it just isn't kept.
    }
  }
  // Newest first, up to the size budget.
  entries.sort((a, b) => b.entry.at - a.entry.at);
  const kept: Entry[] = [];
  let total = 0;
  for (const { entry, size } of entries) {
    if (total + size > MAX_TOTAL) continue;
    kept.push(entry);
    total += size;
  }
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(kept));
  } catch {
    // Full or blocked storage: the page still works, it just loads from the network next time.
  }
}

/** Saves the cache (at most once a second) whenever an answer arrives or is dropped. Returns the unsubscribe. */
export function persistQueries(client: QueryClient) {
  let timer: number | undefined;
  const unsubscribe = client.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' && event.type !== 'removed') return;
    if (event.type === 'updated' && event.action.type !== 'success') return;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => save(client), 1000);
  });
  const flush = () => save(client);
  window.addEventListener('pagehide', flush);
  return () => {
    unsubscribe();
    window.clearTimeout(timer);
    window.removeEventListener('pagehide', flush);
  };
}

/** Forgets every saved answer (sign-out). */
export function clearSavedQueries() {
  try {
    localStorage.removeItem(STORE_KEY);
  } catch {}
}
