import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';

/** EXPO_PUBLIC_API_URL wins; in development the API runs on the machine serving Metro. */
function resolveBaseUrl() {
  const fromEnv = process.env.EXPO_PUBLIC_API_URL;
  if (fromEnv) return fromEnv.replace(/\/$/, '');
  const host = Constants.expoConfig?.hostUri?.split(':')[0] ?? 'localhost';
  return `http://${host}:4000`;
}

export const API_URL = resolveBaseUrl();

const TIMEOUT_MS = 10_000;
const TOKEN_KEY = 'stokd.session';
const ADDRESS_KEY = 'stokd.address';
/** Last profile we saw, so a relaunch without signal still lands on the right screen. */
const USER_KEY = 'stokd.user';

export type User = {
  id: string;
  address: string;
  handle: string | null;
  avatar: string | null;
  country: string | null;
  createdAt: string;
};

export type Session = { address: string; user: User | null };

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

let token: string | null = null;

async function request<T>(path: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  init.signal?.addEventListener('abort', () => controller.abort());

  let res: Response;
  try {
    res = await fetch(API_URL + path, {
      method: init.method ?? 'GET',
      headers: {
        ...(init.body !== undefined && { 'content-type': 'application/json' }),
        ...(token && { authorization: `Bearer ${token}` }),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: controller.signal,
    });
  } catch {
    if (init.signal?.aborted) throw new ApiError(0, 'aborted', 'Request cancelled');
    throw new ApiError(0, 'offline', "Can't reach Stokd right now. Check your connection.");
  } finally {
    clearTimeout(timer);
  }

  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'unknown', data.message ?? 'Something went wrong');
  return data as T;
}

async function rememberUser(user: User | null) {
  if (user) await SecureStore.setItemAsync(USER_KEY, JSON.stringify(user));
  else await SecureStore.deleteItemAsync(USER_KEY);
}

export async function cachedUser(): Promise<User | null> {
  const raw = await SecureStore.getItemAsync(USER_KEY);
  return raw ? (JSON.parse(raw) as User) : null;
}

/** The SIWE message for this address, written by the server around a fresh nonce. */
export async function getSignInMessage(address: string) {
  const res = await request<{ message: string }>(`/v1/auth/nonce?address=${address}`);
  return res.message;
}

export async function verifySignIn(message: string, signature: string): Promise<Session> {
  const res = await request<Session & { token: string }>('/v1/auth/verify', {
    method: 'POST',
    body: { message, signature },
  });
  token = res.token;
  await Promise.all([
    SecureStore.setItemAsync(TOKEN_KEY, res.token),
    SecureStore.setItemAsync(ADDRESS_KEY, res.address),
    rememberUser(res.user),
  ]);
  return { address: res.address, user: res.user };
}

export type Restored =
  | { status: 'signed-out' }
  /** Signed in, but the profile step was never finished. */
  | { status: 'needs-profile'; session: Session }
  | { status: 'ready'; user: User };

/** Works out where a relaunch should land from the stored session. */
export async function restoreSession(): Promise<Restored> {
  const [storedToken, address] = await Promise.all([
    SecureStore.getItemAsync(TOKEN_KEY),
    SecureStore.getItemAsync(ADDRESS_KEY),
  ]);
  if (!storedToken || !address) return { status: 'signed-out' };
  token = storedToken;

  try {
    const user = await fetchMe();
    return { status: 'ready', user };
  } catch (err) {
    if (err instanceof ApiError && err.code === 'no_profile') {
      return { status: 'needs-profile', session: { address, user: null } };
    }
    if (err instanceof ApiError && err.status === 401) {
      await signOut();
      return { status: 'signed-out' };
    }
    // Offline or server trouble: trust what we saw last.
    const user = await cachedUser();
    return user?.handle ? { status: 'ready', user } : { status: 'needs-profile', session: { address, user } };
  }
}

export async function fetchMe() {
  const { user } = await request<{ user: User }>('/v1/me');
  await rememberUser(user);
  return user;
}

export function checkHandle(handle: string, signal?: AbortSignal) {
  return request<{ handle: string; valid: boolean; available: boolean }>(
    `/v1/handles/${encodeURIComponent(handle)}`,
    { signal },
  );
}

export async function saveProfile(profile: { handle: string; avatar: string; country: string }) {
  const { user } = await request<{ user: User }>('/v1/me', { method: 'PUT', body: profile });
  await rememberUser(user);
  return user;
}

export async function signOut() {
  token = null;
  await Promise.all([TOKEN_KEY, ADDRESS_KEY, USER_KEY].map((key) => SecureStore.deleteItemAsync(key)));
}
