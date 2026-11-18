import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';

import type { Priority } from './api';

/**
 * Everything the app has fetched, in memory and on disk. A screen shows what it saw last straight
 * away, even right after a relaunch, and fetches again underneath only once that is older than
 * the query's `staleMs`.
 *
 * Keys that are `me` or start with `me:` belong to the signed-in account and are dropped when the
 * account changes; everything else (stocks, squads, public profiles) is the same for everyone.
 */
export type Query<T> = {
  key: string;
  /** How old the data may get before opening its screen fetches it again. */
  staleMs: number;
  fetch: (priority: Priority, signal: AbortSignal) => Promise<T>;
};

type Entry = { at: number; data: unknown };

/** Bump the version when a response shape changes, so old snapshots are thrown away. */
const NAMESPACE = 'stokd.cache.';
const PREFIX = `${NAMESPACE}v1:`;
/** Snapshots older than this aren't worth showing, even as a placeholder. */
const KEEP_MS = 7 * 24 * 60 * 60_000;

const entries = new Map<string, Entry>();
const listeners = new Map<string, Set<() => void>>();
const inflight = new Map<string, { promise: Promise<unknown>; priority: Priority; controller: AbortController }>();
let accountForgotten = false;

const isAccountKey = (key: string) => key === 'me' || key.startsWith('me:');
const isAbort = (err: unknown) => (err as { code?: string } | null)?.code === 'aborted';
const fresh = (entry: Entry | undefined, staleMs: number): entry is Entry => !!entry && Date.now() - entry.at < staleMs;

function notify(key: string) {
  listeners.get(key)?.forEach((listener) => listener());
}

/** Loads the snapshot saved by the last run. Screens render after it, so their first frame has data. */
export const cacheReady: Promise<void> = (async () => {
  try {
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(NAMESPACE));
    const stale = keys.filter((k) => !k.startsWith(PREFIX));
    for (const [storageKey, raw] of await AsyncStorage.multiGet(keys.filter((k) => k.startsWith(PREFIX)))) {
      const key = storageKey.slice(PREFIX.length);
      try {
        const entry = raw ? (JSON.parse(raw) as Entry) : null;
        if (!entry || Date.now() - entry.at > KEEP_MS) stale.push(storageKey);
        // Anything fetched while this was reading is newer than the snapshot.
        else if (!entries.has(key) && !(accountForgotten && isAccountKey(key))) entries.set(key, entry);
      } catch {
        stale.push(storageKey);
      }
    }
    if (stale.length) AsyncStorage.multiRemove(stale).catch(() => {});
  } catch (err) {
    console.warn('[cache] could not read the saved cache:', err);
  }
  for (const key of entries.keys()) notify(key);
})();

export function getCached<T>(key: string) {
  return entries.get(key)?.data as T | undefined;
}

export function setCached(key: string, data: unknown) {
  const entry = { at: Date.now(), data };
  entries.set(key, entry);
  notify(key);
  AsyncStorage.setItem(PREFIX + key, JSON.stringify(entry)).catch(() => {
    // Still in memory; it just won't be there after a relaunch.
  });
}

/** Drops everything that belongs to the signed-in account. */
export function forgetAccount() {
  accountForgotten = true;
  const keys = new Set([...entries.keys(), ...inflight.keys()].filter(isAccountKey));
  for (const key of keys) {
    inflight.get(key)?.controller.abort();
    inflight.delete(key);
    entries.delete(key);
    notify(key);
  }
  AsyncStorage.multiRemove([...keys].map((k) => PREFIX + k)).catch(() => {});
}

/**
 * Fetches a query and stores the result. Callers asking for the same key share one request; when a
 * screen asks for something that is only being preloaded, the preload is dropped and the fetch runs
 * again in the `now` lane rather than waiting behind other preloads.
 */
export function load<T>(query: Query<T>, priority: Priority = 'now'): Promise<T> {
  const running = inflight.get(query.key);
  if (running && (running.priority === 'now' || priority === 'idle')) return running.promise as Promise<T>;
  running?.controller.abort();

  const controller = new AbortController();
  const promise = query.fetch(priority, controller.signal).then((data) => {
    if (!controller.signal.aborted) setCached(query.key, data);
    return data;
  });
  const slot = { promise, priority, controller };
  inflight.set(query.key, slot);
  const done = () => {
    if (inflight.get(query.key) === slot) inflight.delete(query.key);
  };
  promise.then(done, done);
  return promise;
}

/**
 * Makes sure a query is cached and fresh, preloading in the idle lane by default. Never throws:
 * resolves with whatever is cached (possibly nothing) if the fetch fails.
 */
export async function prefetch<T>(query: Query<T>, priority: Priority = 'idle'): Promise<T | undefined> {
  await cacheReady;
  const entry = entries.get(query.key);
  if (fresh(entry, query.staleMs)) return entry.data as T;
  return load(query, priority).catch(() => getCached<T>(query.key));
}

/**
 * The cached value for a query, kept up to date. Fetches when the cached copy is missing or older
 * than `staleMs`; pass null to fetch nothing yet. `error` is the last failure, cleared on success.
 */
export function useQuery<T>(query: Query<T> | null) {
  const key = query?.key ?? null;
  const latest = useRef(query);
  // Layout effects run before the effects below, so they always see this render's query.
  useLayoutEffect(() => {
    latest.current = query;
  });
  // A failure belongs to the key it happened on, so switching key starts with no error.
  const [failure, setFailure] = useState<{ key: string; err: unknown } | null>(null);
  const error = failure && failure.key === key ? failure.err : null;

  const subscribe = useCallback(
    (listener: () => void) => {
      if (!key) return () => {};
      let set = listeners.get(key);
      if (!set) listeners.set(key, (set = new Set()));
      set.add(listener);
      return () => {
        set.delete(listener);
        if (!set.size) listeners.delete(key);
      };
    },
    [key],
  );
  const entry = useSyncExternalStore(subscribe, () => (key ? entries.get(key) : undefined));

  const run = useCallback(async (isLive: () => boolean = () => true) => {
    const q = latest.current;
    if (!q) return;
    try {
      await load(q, 'now');
      if (isLive()) setFailure(null);
    } catch (err) {
      if (isLive() && !isAbort(err)) setFailure({ key: q.key, err });
    }
  }, []);

  useEffect(() => {
    if (!key) return;
    let live = true;
    cacheReady.then(() => {
      const q = latest.current;
      if (live && q?.key === key && !fresh(entries.get(key), q.staleMs)) run(() => live);
    });
    return () => {
      live = false;
    };
  }, [key, run]);

  /** Fetches again regardless of age, e.g. for pull to refresh. */
  const refresh = useCallback(() => run(), [run]);

  return { data: entry?.data as T | undefined, error, refresh, updatedAt: entry?.at ?? null };
}
