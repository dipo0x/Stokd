import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { AppState, Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

import { forgetAccount, getCached, setCached } from './cache';
import { t } from './i18n';
import { assertSafeSwapCalls } from './swapGuard';

/** EXPO_PUBLIC_API_URL wins; in development the API runs on the machine serving Metro. */
function resolveBaseUrl() {
  const fromEnv = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, '');
  // Release builds talk to the API over TLS only: the session token rides on every request.
  if (!__DEV__) {
    if (!fromEnv?.startsWith('https://')) throw new Error('EXPO_PUBLIC_API_URL must be an https:// URL in release builds');
    return fromEnv;
  }
  if (fromEnv) return fromEnv;
  // Development only: the API runs on the machine serving Metro, over the local network.
  const host = Constants.expoConfig?.hostUri?.split(':')[0] ?? 'localhost';
  return `http://${host}:4000`;
}

export const API_URL = resolveBaseUrl();

const TIMEOUT_MS = 10_000;
/** The 15-minute access token (a 30-day one on builds from before refresh tokens). */
const TOKEN_KEY = 'stokd.session';
/** The 30-day refresh token, spent on every renewal (POST /auth/refresh). Keychain only, never AsyncStorage. */
const REFRESH_KEY = 'stokd.refresh';
/** Tells the API this is the app: it answers sign-ins with an access and a refresh token, never cookies. */
const CLIENT = { 'x-stokd-client': 'mobile' };
const ADDRESS_KEY = 'stokd.address';
/** Last profile we saw, so a relaunch without signal still lands on the right screen. */
const USER_KEY = 'stokd.user';
/** The Expo push token this phone last registered with the server, so sign-out can remove it. */
const PUSH_TOKEN_KEY = 'stokd.pushToken';
/**
 * Readable whenever the phone has been unlocked once since boot. The default (only while
 * unlocked) fails when iOS pre-launches the app in the background, which used to look like
 * "no saved session" and sent people back to sign-in. THIS_DEVICE_ONLY: never in an iCloud /
 * iTunes backup and never restored onto another phone. Existing items pick this up the next time
 * the session is refreshed (refreshSession re-saves them on every launch).
 */
const KEYCHAIN = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };

export type User = {
  id: string;
  address: string;
  handle: string | null;
  avatar: string | null;
  country: string | null;
  createdAt: string;
  /** Whether others can see this account's portfolio. Absent from servers before the setting existed: public. */
  portfolioPublic?: boolean;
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

/**
 * Two lanes. `now` is anything the person asked for: a screen they opened, a pull to refresh, a
 * save, a payment. `idle` is preloading screens they haven't opened yet; it only uses the network
 * while nothing in `now` is waiting, and a preload caught mid-flight by a tap is cancelled and
 * queued again, so it never holds a connection the tap needs.
 */
export type Priority = 'now' | 'idle';
export type ReadOptions = { priority?: Priority; signal?: AbortSignal };

/** Preloads running at once. */
const IDLE_SLOTS = 2;
/** How long preloading stays paused after the last `now` request, so a screen's follow-up calls go first. */
const QUIET_MS = 300;

let urgent = 0;
let quiet = false;
let quietTimer: ReturnType<typeof setTimeout> | undefined;
let idleRunning = 0;
const idleWaiting: (() => void)[] = [];
const idleInFlight = new Set<AbortController>();

const idleMayRun = () => urgent === 0 && !quiet && idleRunning < IDLE_SLOTS;

function pumpIdle() {
  while (idleMayRun() && idleWaiting.length) {
    idleRunning++;
    idleWaiting.shift()!();
  }
}

/** Resolves with a preload slot reserved. */
function takeIdleSlot() {
  if (idleMayRun()) {
    idleRunning++;
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => idleWaiting.push(resolve));
}

function releaseIdleSlot() {
  idleRunning--;
  pumpIdle();
}

function beginUrgent() {
  urgent++;
  quiet = true;
  clearTimeout(quietTimer);
  for (const preload of idleInFlight) preload.abort();
}

function endUrgent() {
  urgent--;
  if (urgent > 0) return;
  quietTimer = setTimeout(() => {
    quiet = false;
    pumpIdle();
  }, QUIET_MS);
}

type RequestInit = { method?: string; body?: unknown; signal?: AbortSignal; timeoutMs?: number; priority?: Priority };

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (init.priority !== 'idle') {
    beginUrgent();
    try {
      return await send<T>(path, init);
    } finally {
      endUrgent();
    }
  }

  for (;;) {
    await takeIdleSlot();
    const preempt = new AbortController();
    const cancel = () => preempt.abort();
    init.signal?.addEventListener('abort', cancel);
    if (init.signal?.aborted) preempt.abort();
    idleInFlight.add(preempt);
    try {
      return await send<T>(path, { ...init, signal: preempt.signal });
    } catch (err) {
      // Cancelled by the caller: give up. Cancelled by a tap: back in the queue.
      if (init.signal?.aborted || !preempt.signal.aborted) throw err;
    } finally {
      idleInFlight.delete(preempt);
      init.signal?.removeEventListener('abort', cancel);
      releaseIdleSlot();
    }
  }
}

type Renewal = 'ok' | 'rejected' | 'offline';
let renewing: Promise<Renewal> | null = null;

/**
 * Spends the refresh token for a new access and refresh token, and stores both in the keychain. One at a time,
 * however many requests ask: the API treats a refresh token presented twice as stolen and signs the session out.
 * A phone updated from a build without refresh tokens has only the old 30-day token: that is swapped here, once,
 * for a refresh token. 'rejected' means the session is over; 'offline' means try again later.
 */
function renewSession(): Promise<Renewal> {
  renewing ??= (async (): Promise<Renewal> => {
    const refreshToken = await SecureStore.getItemAsync(REFRESH_KEY, KEYCHAIN).catch(() => null);
    const current = token ?? (await SecureStore.getItemAsync(TOKEN_KEY, KEYCHAIN).catch(() => null));
    if (!refreshToken && !current) return 'rejected';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    let res: Response;
    try {
      res = await fetch(`${API_URL}/auth/refresh`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...CLIENT, ...(!refreshToken && current ? { authorization: `Bearer ${current}` } : {}) },
        body: JSON.stringify(refreshToken ? { refreshToken } : {}),
        signal: controller.signal,
      });
    } catch {
      return 'offline';
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) return res.status === 401 || res.status === 403 ? 'rejected' : 'offline';
    const data = (await res.json().catch(() => null)) as { token?: string; refreshToken?: string; address?: string } | null;
    if (!data?.token || !data.refreshToken) return 'offline';
    token = data.token;
    await Promise.all([
      SecureStore.setItemAsync(TOKEN_KEY, data.token, KEYCHAIN),
      SecureStore.setItemAsync(REFRESH_KEY, data.refreshToken, KEYCHAIN),
      data.address ? SecureStore.setItemAsync(ADDRESS_KEY, data.address, KEYCHAIN) : undefined,
    ]);
    return 'ok';
  })().finally(() => {
    renewing = null;
  });
  return renewing;
}

/**
 * Set by the wallet: signs in again with the wallet on this phone and stores the new session. Used when the
 * server stops accepting the session mid-use (signed out elsewhere, secret changed), so nobody has to type
 * their 12 words just because a session ended.
 */
let reauth: (() => Promise<unknown>) | null = null;
let reauthing: Promise<boolean> | null = null;
export function setReauth(fn: () => Promise<unknown>) {
  reauth = fn;
}

/** One re-sign-in at a time, however many requests were rejected together. False if there's no wallet to do it with. */
function signBackIn(): Promise<boolean> {
  if (!reauth) return Promise.resolve(false);
  reauthing ??= reauth()
    .then((session) => !!session)
    .finally(() => {
      reauthing = null;
    });
  return reauthing;
}

async function send<T>(path: string, init: RequestInit): Promise<T> {
  try {
    return await sendOnce<T>(path, init);
  } catch (err) {
    // A rejected session on a normal request. First renew it with the refresh token (the access token only lasts
    // 15 minutes); failing that, sign back in with the wallet here (the session only; the wallet is never touched).
    // Either way, try once more. Sign-in calls themselves are excluded, so this can't loop.
    if (!(err instanceof ApiError) || err.status !== 401 || path.startsWith('/v1/auth/') || path.startsWith('/auth/') || !token) throw err;
    const renewed = await renewSession();
    if (renewed === 'ok') return sendOnce<T>(path, init);
    if (renewed === 'offline') throw new ApiError(0, 'offline', t('errors.offline'));
    const signedBack = await signBackIn().catch((e) => {
      // Offline or server trouble while signing back in: say that, not "signed out", so nobody is logged out for it.
      if (e instanceof ApiError && e.code === 'offline') throw e;
      return false;
    });
    if (!signedBack) throw err;
    return sendOnce<T>(path, init);
  }
}

async function sendOnce<T>(path: string, init: RequestInit) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), init.timeoutMs ?? TIMEOUT_MS);
  init.signal?.addEventListener('abort', () => controller.abort());

  // The session lives in memory; if it was lost (a Fast Refresh or reload of this module while the app
  // stayed open) pick it back up from the keychain instead of sending the request without it.
  if (!token) token = await SecureStore.getItemAsync(TOKEN_KEY, KEYCHAIN).catch(() => null);

  let res: Response;
  try {
    res = await fetch(API_URL + path, {
      method: init.method ?? 'GET',
      headers: {
        ...CLIENT,
        ...(init.body !== undefined && { 'content-type': 'application/json' }),
        ...(token && { authorization: `Bearer ${token}` }),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: controller.signal,
    });
  } catch {
    if (init.signal?.aborted) throw new ApiError(0, 'aborted', 'Request cancelled');
    throw new ApiError(0, 'offline', t('errors.offline'));
  } finally {
    clearTimeout(timer);
  }

  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  // 451: the server won't trade for this person (lib/eligibility.ts opens the residence sheet or says why).
  if (res.status === 451) restrictedListener?.(data.error ?? 'region_restricted', data.message ?? t('errors.generic'), path);
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'unknown', data.message ?? t('errors.generic'));
  return data as T;
}

async function rememberUser(user: User | null) {
  if (user) await SecureStore.setItemAsync(USER_KEY, JSON.stringify(user), KEYCHAIN);
  else await SecureStore.deleteItemAsync(USER_KEY);
}

export async function cachedUser(): Promise<User | null> {
  const raw = await SecureStore.getItemAsync(USER_KEY);
  return raw ? (JSON.parse(raw) as User) : null;
}

/** A fresh single-use nonce for the wallet to put in the sign-in message it writes itself. */
export async function getSignInNonce() {
  const res = await request<{ nonce: string }>('/v1/auth/nonce');
  return res.nonce;
}

/** Tells the server what the wallet answered during sign-in (shapes only, never secrets). Never throws. */
export function reportAuthDiag(event: string, detail = '') {
  fetch(`${API_URL}/v1/diag/auth`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ event: event.slice(0, 40), detail: detail.slice(0, 240) }),
  }).catch(() => {});
}

/** The SIWE message for this address, written by the server around a fresh nonce. */
/** Asks the server whether this looks like a real, deliverable address. Throws with a readable reason if not. */
export async function checkEmail(email: string): Promise<string> {
  const res = await request<{ ok: true; email: string }>('/v1/auth/email-check', { method: 'POST', body: { email } });
  return res.email;
}

/** Stokd emails a six-digit code to this address. */
export async function sendEmailCode(email: string) {
  await request<{ sent: true }>('/v1/auth/email/send', { method: 'POST', body: { email: email.trim() } });
}

/** Checks the code. `proof` is spent when the profile is saved; `existing` says an account already uses this email. */
export function verifyEmailCode(email: string, code: string) {
  return request<{ proof: string; email: string; existing: boolean; address: string | null }>('/v1/auth/email/verify', {
    method: 'POST',
    body: { email: email.trim(), code: code.trim() },
  });
}

export async function getSignInMessage(address: string) {
  const res = await request<{ message: string }>(`/v1/auth/nonce?address=${address}`);
  return res.message;
}

export async function verifySignIn(message: string, signature: string): Promise<Session> {
  const res = await request<Session & { token: string; refreshToken?: string }>('/v1/auth/verify', {
    method: 'POST',
    body: { message, signature },
  });
  return startSession(res);
}

/** Keeps a fresh session from the server: access and refresh tokens, address and profile, in memory and the keychain. */
async function startSession(res: Session & { token: string; refreshToken?: string }): Promise<Session> {
  token = res.token;
  // Another wallet may have been signed in on this phone before; none of its data carries over.
  forgetAccount();
  if (res.user) setCached('me', res.user);
  await Promise.all([
    SecureStore.setItemAsync(TOKEN_KEY, res.token, KEYCHAIN),
    // A server from before refresh tokens sends none: drop any left from an earlier sign-in, it belongs to that one.
    res.refreshToken ? SecureStore.setItemAsync(REFRESH_KEY, res.refreshToken, KEYCHAIN) : SecureStore.deleteItemAsync(REFRESH_KEY, KEYCHAIN),
    SecureStore.setItemAsync(ADDRESS_KEY, res.address, KEYCHAIN),
    rememberUser(res.user),
  ]);
  return { address: res.address, user: res.user };
}

/** Passkey sign-in: the server's request options for the OS passkey sheet. */
export function passkeyLoginOptions() {
  return request<{ challenge: string; rpId: string; timeout?: number; userVerification?: 'required' | 'preferred' | 'discouraged' }>(
    '/v1/auth/passkey/login/options',
    { method: 'POST', body: {} },
  );
}

/** Checks what the passkey signed and starts the session, the same as a wallet sign-in. */
export async function verifyPasskeyLogin(response: unknown): Promise<Session> {
  const res = await request<Session & { token: string; refreshToken?: string }>('/v1/auth/passkey/login/verify', { method: 'POST', body: { response } });
  return startSession(res);
}

/** Options for making a passkey for the signed-in account. */
export function passkeyRegisterOptions() {
  return request<Record<string, unknown> & { challenge: string }>('/v1/auth/passkey/register/options', { method: 'POST', body: {} });
}

/** Saves the new passkey's public key on the server. */
export function verifyPasskeyRegistration(response: unknown) {
  return request<{ ok: true; id: string }>('/v1/auth/passkey/register/verify', { method: 'POST', body: { response } });
}

export type Restored =
  | { status: 'signed-out' }
  /** Signed in, but the profile step was never finished. */
  | { status: 'needs-profile'; session: Session }
  | { status: 'ready'; user: User };

/** Resolves once the app is in the foreground (iOS may start it early, in the background). */
function whenActive() {
  if (AppState.currentState === 'active') return Promise.resolve();
  return new Promise<void>((resolve) => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      sub.remove();
      resolve();
    });
  });
}

/** Keychain reads can fail right at launch; wait for the foreground and retry before giving up. */
async function readSecure(key: string) {
  await whenActive();
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return await SecureStore.getItemAsync(key, KEYCHAIN);
    } catch (err) {
      console.warn(`[session] keychain read of ${key} failed (attempt ${attempt + 1}):`, err);
      await new Promise((r) => setTimeout(r, 200 * (attempt + 1)));
    }
  }
  return null;
}

/**
 * Renews the session on launch (refresh-token rotation), which also re-saves it with the current keychain
 * setting. A refresh token is good for 30 days from its last use, so opening the app at least once a month keeps
 * you signed in. Failures are ignored here: a request that gets a 401 renews or signs back in by itself.
 */
async function refreshSession() {
  const r = await renewSession();
  if (r !== 'ok') console.warn(`[session] could not renew the session at launch (${r})`);
}

/** The wallet address a session token was issued for (its `sub`), without verifying it. */
function addressFromToken(jwt: string): string | null {
  try {
    const payload = jwt.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/');
    const sub = JSON.parse(atob(payload)).sub;
    return typeof sub === 'string' ? sub : null;
  } catch {
    return null;
  }
}

/** Works out where a relaunch should land from the stored session. */
export async function restoreSession(): Promise<Restored> {
  const storedToken = await readSecure(TOKEN_KEY);
  if (!storedToken) {
    console.log('[session] no saved token: showing sign-in');
    return { status: 'signed-out' };
  }
  // The address is also inside the token, so losing its own key must not log anyone out.
  const address = (await readSecure(ADDRESS_KEY)) ?? addressFromToken(storedToken);
  if (!address) {
    console.warn('[session] saved token is unreadable: showing sign-in');
    return { status: 'signed-out' };
  }
  token = storedToken;

  try {
    const user = await fetchMe();
    void refreshSession();
    return { status: 'ready', user };
  } catch (err) {
    if (err instanceof ApiError && err.code === 'no_profile') {
      void refreshSession();
      return { status: 'needs-profile', session: { address, user: null } };
    }
    if (err instanceof ApiError && err.status === 401) {
      console.warn('[session] server rejected the saved token (expired, or the server secret changed): showing sign-in');
      await signOut();
      return { status: 'signed-out' };
    }
    // Offline or server trouble: trust what we saw last, and never sign out for it.
    console.warn('[session] could not reach the server; using the last known profile:', err instanceof Error ? err.message : err);
    const user = await cachedUser().catch(() => null);
    if (user && !getCached('me')) setCached('me', user);
    return user?.handle ? { status: 'ready', user } : { status: 'needs-profile', session: { address, user } };
  }
}

export async function fetchMe(opts: ReadOptions = {}) {
  const { user } = await request<{ user: User }>('/v1/me', opts);
  setCached('me', user);
  await rememberUser(user);
  return user;
}

export function checkHandle(handle: string, signal?: AbortSignal) {
  return request<{ handle: string; valid: boolean; available: boolean }>(
    `/v1/handles/${encodeURIComponent(handle)}`,
    { signal },
  );
}

export async function saveProfile(profile: { handle: string; avatar: string; country: string; emailProof?: string; notUsPerson?: true }) {
  // `source` says which app this account started in; the server keeps it from the first save only.
  const source = Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : undefined;
  const { user } = await request<{ user: User }>('/v1/me', { method: 'PUT', body: { ...profile, source } });
  setCached('me', user);
  await rememberUser(user);
  return user;
}

/**
 * Signs out this phone: first asks the server to revoke this sign-in (its refresh family, best effort, a few
 * seconds at most; offline or an already-rejected token is fine), then forgets the session on this device.
 */
export async function signOut() {
  const current = token ?? (await SecureStore.getItemAsync(TOKEN_KEY, KEYCHAIN).catch(() => null));
  const refreshToken = await SecureStore.getItemAsync(REFRESH_KEY, KEYCHAIN).catch(() => null);
  const pushToken = await SecureStore.getItemAsync(PUSH_TOKEN_KEY, KEYCHAIN).catch(() => null);
  if (current && pushToken) {
    // Stop this phone's pushes for the account first, while the session is still good: logout ends it.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3_000);
    await fetch(`${API_URL}/v1/me/push-tokens/${encodeURIComponent(pushToken)}`, {
      method: 'DELETE',
      headers: { ...CLIENT, authorization: `Bearer ${current}` },
      signal: controller.signal,
    })
      .catch(() => {})
      .finally(() => clearTimeout(timer));
  }
  if (refreshToken || current) {
    // A plain fetch, not request(): no retry queue, no recursion into signOut on a 401. A phone that only has an
    // old 30-day token (no refresh token) ends it with sign out everywhere, the only way that token can be ended.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4_000);
    await fetch(`${API_URL}${refreshToken ? '/auth/logout' : '/v1/auth/logout'}`, {
      method: 'POST',
      headers: refreshToken ? { ...CLIENT, 'content-type': 'application/json' } : { ...CLIENT, authorization: `Bearer ${current}` },
      body: refreshToken ? JSON.stringify({ refreshToken }) : undefined,
      signal: controller.signal,
    })
      .catch(() => {})
      .finally(() => clearTimeout(timer));
  }
  token = null;
  forgetAccount();
  await Promise.all([TOKEN_KEY, REFRESH_KEY, ADDRESS_KEY, USER_KEY, PUSH_TOKEN_KEY].map((key) => SecureStore.deleteItemAsync(key)));
  // An alert-switch change that never reached the server belongs to this account; don't send it for the next one.
  await AsyncStorage.removeItem('stokd.prefs.pending').catch(() => {});
}

/** The address of the account signed in on this phone, whether or not its wallet is here. */
export async function sessionAddress(): Promise<string | null> {
  const stored = await readSecure(ADDRESS_KEY);
  if (stored) return stored;
  const current = token ?? (await readSecure(TOKEN_KEY));
  return current ? addressFromToken(current) : null;
}

/** Whether a session is held on this phone (not whether the server still accepts it). */
export async function hasSession() {
  return !!(token ?? (await SecureStore.getItemAsync(TOKEN_KEY, KEYCHAIN).catch(() => null)));
}

/** The push token this phone last registered for the signed-in account, if any. */
export function registeredPushToken() {
  return SecureStore.getItemAsync(PUSH_TOKEN_KEY, KEYCHAIN).catch(() => null);
}

/** Which pushes the account wants, shared across its phones. */
export type PushPrefs = { squadAlerts: boolean; boostAlerts: boolean };

/** The account's PIN (kept on the server so a reinstall or a new phone doesn't lose it). `left` is the tries remaining. */
export type PinState = { set: boolean; left: number };

export function getPinState() {
  return request<PinState>('/v1/me/pin');
}

export function savePin(pin: string) {
  return request<PinState>('/v1/me/pin', { method: 'PUT', body: { pin } });
}

/** Checks a PIN against the account's. The server counts wrong tries and refuses with 423 once they run out. */
export function verifyPin(pin: string) {
  return request<{ ok: boolean; left: number }>('/v1/me/pin/verify', { method: 'POST', body: { pin } });
}

export function resetPinTriesOnServer() {
  return request<void>('/v1/me/pin/reset-tries', { method: 'POST' });
}

export function getPushPrefs() {
  return request<PushPrefs>('/v1/me/push-prefs');
}

/** Saves one or both switches; the server answers with both. */
export function savePushPrefs(prefs: Partial<PushPrefs>) {
  return request<PushPrefs>('/v1/me/push-prefs', { method: 'PUT', body: prefs });
}

/** Sends this phone's Expo push token to the server for the signed-in account. */
export async function registerPushToken(pushToken: string, platform: 'ios' | 'android') {
  await request<void>('/v1/me/push-tokens', { method: 'POST', body: { token: pushToken, platform } });
  await SecureStore.setItemAsync(PUSH_TOKEN_KEY, pushToken, KEYCHAIN);
}

/** Stops pushes to this phone for the signed-in account. */
export async function unregisterPushToken(pushToken: string) {
  await request<void>(`/v1/me/push-tokens/${encodeURIComponent(pushToken)}`, { method: 'DELETE' });
  await SecureStore.deleteItemAsync(PUSH_TOKEN_KEY);
}

export type OpenSquad = {
  id: string;
  /** Short shareable code for links, in place of the serial `id`. */
  code: string;
  creator: string;
  stock: { address: string; symbol: string | null; name: string | null; decimals: number | null };
  seats: number;
  seatsTaken: number;
  seatsLeft: number;
  /** USDC base units (6 decimals). */
  seatPrice: string;
  deadline: string;
};

export type MySquad = OpenSquad & { status: 'open' | 'filled' | 'refunded' };

/** Squads this wallet has a seat in, by status. */
export async function fetchMySquads(address: string, status: 'open' | 'filled' | 'refunded', opts: ReadOptions = {}) {
  const { squads } = await request<{ squads: MySquad[] }>(`/v1/squads?status=${status}&member=${address}&limit=50`, opts);
  return squads;
}

/** Squads still filling, closest to full first. */
export async function fetchOpenSquads(limit = 30, opts: ReadOptions = {}) {
  const { squads } = await request<{ squads: OpenSquad[] }>(`/v1/squads?status=open&limit=${limit}`, opts);
  return squads;
}

/** Whether Stokd is taking buys right now (it isn't over a weekend or US market holiday), the same for every stock. */
export const fetchBuying = (opts: ReadOptions = {}) => request<BuyingPause>('/v1/buying', opts);

/** The signed-in wallet's USDC cash balance, in 6-decimal base units. */
export async function fetchBalance(opts: ReadOptions = {}) {
  const { usdc } = await request<{ usdc: string; configured: boolean }>('/v1/me/balance', opts);
  return usdc;
}

export type ActivityEntry = {
  id: string;
  kind: 'filled' | 'boost' | 'deposit' | 'withdrawal' | 'refund' | 'seat' | 'sale';
  title: string;
  subtitle: string;
  amount: string;
  amountNote?: string;
  /** Signed dollars for money moves; in positive, out negative. */
  value?: number;
  /** Where it stands: done, still waiting, or undone (a refunded seat). */
  status: 'completed' | 'pending' | 'reversed';
  pending?: boolean;
  at: string;
  ticker?: string;
  icon?: string | null;
  network?: 'base' | 'base-sepolia';
};

/** The signed-in wallet's money in, seats, fills and refunds on the chosen network, newest first. */
export async function fetchActivity(network: 'mainnet' | 'testnet', opts: ReadOptions = {}) {
  const { items } = await request<{ items: ActivityEntry[]; depositsOk: boolean }>(`/v1/me/activity?network=${network}`, opts);
  return items;
}

/** Emails the signed-in person a statement (with a CSV) for a period. Returns the masked address it went to. */
export async function emailStatement(
  network: 'mainnet' | 'testnet',
  options: { from?: string; to?: string; kinds?: string[]; email?: string },
) {
  return request<{ sent: true; to: string; entries: number }>('/v1/me/statement', { method: 'POST', body: { network, ...options } });
}

export type PublicUser = { address: string; handle: string | null; avatar: string | null };
export type RecommendedUser = PublicUser & {
  squads: number;
  /** USDC base units bought through filled squads. */
  invested: string;
  /** Different stocks held. */
  stocks: number;
};

/** People whose handle starts with `q`. */
export async function searchUsers(q: string, signal?: AbortSignal) {
  const { users } = await request<{ users: PublicUser[] }>(`/v1/users?q=${encodeURIComponent(q)}&limit=20`, { signal });
  return users;
}

/** Most active squad members: what search shows before you type. */
export async function recommendedUsers(opts: ReadOptions = {}) {
  const { users } = await request<{ users: RecommendedUser[] }>('/v1/users/recommended?limit=12', opts);
  return users;
}

export type SquadMember = PublicUser & {
  payer: string;
  /** USDC base units paid in. */
  amount: string;
  /** Stock received, once the squad has filled. */
  shares: string | null;
  refunded: boolean;
  takenAt: string;
};

export type SquadDetail = { squad: OpenSquad & { status: 'open' | 'filled' | 'refunded' }; members: SquadMember[] };

export function fetchSquad(id: string, opts: ReadOptions = {}) {
  return request<SquadDetail>(`/v1/squads/${id}`, opts);
}

export type Holding = {
  stock: string;
  symbol: string | null;
  name: string | null;
  decimals: number | null;
  shares: string;
  invested: string;
  squads: number;
};

export type Portfolio = {
  user: PublicUser & { country?: string | null; joinedAt: string };
  /**
   * The owner made it private. Seen by anyone else, the money is left out (empty holdings, nothing invested);
   * seen by the owner, everything is there and this says only they can see it.
   */
  private?: boolean;
  holdings: Holding[];
  invested: string;
  openSeats: number;
  /** Mark-to-market from live NAV feeds; null when any holding has no priced feed. */
  performance: { value: string; pnl: string; pnlPct: number | null; dayChange: string | null; dayChangePct: number | null } | null;
};

export type HistoryRange = '24h' | '7d' | '30d' | 'all';
export type HistoryPoint = { t: number; value: number; invested: number };

/** Portfolio value and what was put in, over time, from the points the server records. */
export async function fetchPortfolioHistory(handle: string, range: HistoryRange, opts: ReadOptions = {}) {
  const { points } = await request<{ range: HistoryRange; points: HistoryPoint[] }>(
    `/v1/users/${encodeURIComponent(handle)}/portfolio/history?range=${range}`,
    opts,
  );
  return points;
}

/** A stock token actually in the wallet on Base, however it got there (GET /v1/me/positions). */
export type WalletPosition = {
  address: string;
  symbol: string;
  name: string;
  icon: string | null;
  decimals: number;
  raw: string;
  shares: number;
  price: number | null;
  priceSource: string | null;
  value: number | null;
  /** From Moralis: average price paid, USD put in, profit already taken, and paper gain or loss. Null without it. */
  avgBuy: number | null;
  invested: number | null;
  realized: number | null;
  unrealized: number | null;
};
export type WalletPositions = { positions: WalletPosition[]; total: number; balancesFrom: 'alchemy' | 'moralis' | 'rpc' | null; profitFrom: 'moralis' | null };

/** Every stock token in the signed-in wallet on Base, with cost and profit when the server has Moralis. */
export function fetchPositions(opts: ReadOptions = {}) {
  return request<WalletPositions>('/v1/me/positions', opts);
}

/** Whether others can see this account's portfolio (holdings, amounts, performance, ranking). */
export function setPortfolioPublic(value: boolean) {
  return request<{ public: boolean }>('/v1/me/portfolio-visibility', { method: 'PUT', body: { public: value } });
}

export function fetchPortfolio(handle: string, opts: ReadOptions = {}) {
  return request<Portfolio>(`/v1/users/${encodeURIComponent(handle)}/portfolio`, opts);
}

/** One entry of the account activity log (Settings > Security). `kind` is the backend's SecurityEventKind. */
export type SecurityEvent = { id: string; kind: string; device: string | null; country: string | null; detail: string | null; createdAt: string };
/** One signed-in device. `current`: this phone. */
export type SignedInSession = { id: string; device: string | null; country: string | null; signedInAt: string; lastActiveAt: string; current: boolean };

/** The account activity log, newest first; `before` (an entry's createdAt) pages back. */
export function fetchSecurityEvents(before?: string) {
  return request<{ events: SecurityEvent[]; next: string | null }>(`/v1/me/security/events${before ? `?before=${encodeURIComponent(before)}` : ''}`);
}

/** Every device signed in to this account. */
export function fetchSessions() {
  return request<{ sessions: SignedInSession[] }>('/v1/me/sessions');
}

/** Signs out one other device at once. */
export function signOutSession(id: string) {
  return request<void>(`/v1/me/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/** Lock my account: every device signed out (this one too) and every AI app cut off. */
export function lockAccount() {
  return request<{ locked: true; agentsCut: number }>('/v1/me/lock', { method: 'POST', body: {} });
}

/** The anti-phishing code every Stokd email carries, or null. */
export function fetchAntiPhishingCode() {
  return request<{ code: string | null }>('/v1/me/anti-phishing-code');
}

export function setAntiPhishingCode(code: string | null) {
  return request<{ code: string | null }>('/v1/me/anti-phishing-code', { method: 'PUT', body: { code } });
}

/** Asks for the account to be deleted. Nothing is deleted: Stokd emails the person to confirm. Returns the masked address. */
export async function requestAccountDeletion() {
  return request<{ sent: true; to: string }>('/v1/me/delete-request', { method: 'POST' });
}

export type Stock = {
  address: string;
  symbol: string;
  name: string;
  decimals: number;
  /** Company icon from Coinbase's Tokenized Stocks API, when it has one. */
  icon: string | null;
  /** Chainlink NAV, when this stock has a feed. Freezes while the US market is closed. */
  price: ({ value: string; updatedAt: string; change24hPct: number | null; spark: number[] | null; source?: PriceSource } & PriceMeta) | null;
  /** Where it can be bought on Base right now; null means there is no market yet. */
  market?: DexMarket | null;
  openSquads: number;
  /** USDC base units already committed across open squads. */
  stacked: string;
  filledSquads: number;
  /** USDC base units bought through filled squads, all time. */
  bought: string;
  holders: number;
  /** Where it's bought: on Base through its market, or on Solana through its xStock. Older servers leave it out. */
  chain?: StockChain;
  /** The xStock it's bought through when it's bought on Solana (null otherwise). */
  xstock?: XStockRef | null;
  /** True when it can be bought anywhere: a Base market or an xStock. */
  buyable?: boolean;
  /** What can be done with it today. Older servers leave it out. */
  state?: StockState;
  /** Coinbase tokens in existence (whole tokens); 0 = never issued, null = unknown. */
  supply?: number | null;
  /** Shares per token: a token is worth the share price times this. */
  multiplier?: number;
  isin?: string | null;
  /** Another issuer's 1:1 token it can be bought as instead, when there's no market on Base. */
  equivalent?: StockEquivalent | null;
  /** How it's bought on Base: the routers that passed Stokd's price check. Null: no market on Base. */
  route?: BaseRoute | null;
};

export type StockChain = 'base' | 'solana';
export type XStockRef = { mint: string; costPct: number | null; liquidityUsd: number };
/**
 * base: buy the Coinbase token on Base. equivalent: buy another issuer's 1:1 token instead.
 * issued: Coinbase tokens exist but nothing can fill a buy on Base. not_issued: Coinbase hasn't minted any yet.
 */
export type StockState = 'base' | 'equivalent' | 'issued' | 'not_issued';
export type PriceSource = 'chainlink' | 'pool' | 'nasdaq' | 'jupiter';
/** US market session as Nasdaq last reported it. */
export type MarketStatus = 'open' | 'pre' | 'after' | 'closed';
/** What a price is and where it came from, for its source label. Older servers leave these out. */
export type PriceMeta = {
  /** Plain English source name from the server (the app builds its own, translated). */
  label?: string;
  marketStatus?: MarketStatus | null;
  /** nasdaq: where the underlying share is listed ("Nasdaq", "NYSE", ...). */
  exchange?: string | null;
  /** nasdaq: last sale of one underlying share (value = sharePrice x multiplier). */
  sharePrice?: number | null;
  multiplier?: number;
  /** nasdaq: false when the last sale is a close given as a date only. */
  hasTime?: boolean;
  /** pool: the venue ("aerodrome", "uniswap", ...). */
  venue?: string | null;
  /** Stock page only: 'share' = the underlying share itself (no token has been issued). */
  basis?: 'token' | 'share';
};
/** The price as the stock page and list show it. */
export type PriceInfo = { value: string; updatedAt: string; change24hPct: number | null; spark: number[] | null; source?: PriceSource } & PriceMeta;
export type ChartSource = 'chainlink' | 'pool' | 'nasdaq' | 'history';
/** Tokens created and redeemed on Base (mints and burns), and how supply moved. Amounts are whole tokens. */
export type StockFlows = {
  supply: number | null;
  supplyChange24h: number | null;
  supplyChange7d: number | null;
  created24h: number | null;
  redeemed24h: number | null;
  recent: { kind: 'created' | 'redeemed'; wallet: string; amount: number; at: string; txHash: string }[];
  /** How far back creations and redemptions are tracked; null while not tracked yet. */
  since: string | null;
};
export type SwapRouter = 'velora' | 'kyber';
export type BaseRoute = {
  /** Routers whose live $25 buy passed the price check; empty until the first check has run. */
  via: SwapRouter[];
  check: 'reference' | 'routers_agree' | 'pending';
  quotedUsdPerToken: number | null;
  checkedAt: string | null;
  /** Its deepest DexScreener pool, when it has one. */
  pool: DexMarket | null;
};

/**
 * Can a contract buy this stock: squads and sponsor allowances pin Velora's router, so a stock only KyberSwap
 * routes can be bought by a person but not by them. Before the first route check (`via` empty) the pool decides.
 */
export function contractBuyable(s: { market?: DexMarket | null; route?: BaseRoute | null }): boolean {
  if (s.route === undefined) return !!s.market;
  return !!s.route && (s.route.via.length === 0 || s.route.via.includes('velora'));
}
export type StockEquivalent = {
  issuer: string;
  chain: 'solana';
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  logo: string | null;
  isin: string | null;
  ticker: string;
  route: 'relay' | 'ondo';
  costPct: number | null;
  liquidityUsd: number | null;
  price: number | null;
  change24hPct: number | null;
};

/** A stock page id that is a Solana mint (base58) rather than a Base token address. */
export const isMint = (id: string) => !id.startsWith('0x');
/** Where a stock is bought; an older server that doesn't say only lists Base stocks. */
export const chainOf = (s: Pick<Stock, 'chain'>): StockChain => s.chain ?? 'base';
/** Whether the stock can be bought at all, on either chain. */
export const isBuyable = (s: Pick<Stock, 'buyable' | 'market' | 'xstock'>) => s.buyable ?? !!(s.market || s.xstock);

export async function fetchStocks(opts: ReadOptions = {}) {
  const { stocks } = await request<{ stocks: Stock[] }>('/v1/stocks', opts);
  return stocks;
}

/** Open squads for one stock. */
export async function fetchStockSquads(stock: string, opts: ReadOptions = {}) {
  const { squads } = await request<{ squads: OpenSquad[] }>(`/v1/squads?status=open&stock=${stock}&limit=50`, opts);
  return squads;
}

// ---------------------------------------------------------------- stock page

export type ChartRange = '1D' | '1W' | '1M' | 'ALL';
export type ChartPoint = { t: number; v: number };
export type RangeSummary = { open: number; high: number; low: number; change: number; changePct: number };

export type StockDetail = {
  stock: { address: string; symbol: string; name: string; decimals: number; icon: string | null };
  /** Where it's bought. For a Solana mint the page is built from Solana sources: `token` is null. */
  chain?: StockChain;
  xstock?: XStockRef | null;
  /** Chainlink NAV (for a stock bought on Solana, its live market price). Null for stocks without a feed or a published NAV. */
  quote: {
    nav: number;
    updatedAt: string | null;
    /** NAV 24 hours before the latest update. */
    previous: number | null;
    change24h: number | null;
    change24hPct: number | null;
    day: RangeSummary | null;
    sinceListing: RangeSummary | null;
    hasFeed: boolean;
  } | null;
  chart: { range: ChartRange; points: ChartPoint[] | null; source?: ChartSource | null; basis?: 'token' | 'share' };
  /** The page's headline price with its source; null when no source prices it. Older servers leave it out. */
  price?: PriceInfo | null;
  stats: { sharePrice: number | null; marketCap: number | null; peRatio: number | null; dividendYield: number | null };
  token: {
    description: string | null;
    isin: string | null;
    adgmIsin: string | null;
    multiplier: number;
    totalSupply: number | null;
    onchainValue: number | null;
    firstMint: string | null;
    pausedFeatures: string[];
  } | null;
  company: {
    name: string;
    summary: string | null;
    ceo: string | null;
    founded: string | null;
    headquarters: string | null;
    employees: number | null;
    website: string | null;
    industry: string | null;
    cik: string | null;
    wikipediaUrl: string | null;
  } | null;
  fundamentals: {
    quarters: { end: string; revenue: number | null; netIncome: number | null; eps: number | null }[];
    ttm: {
      revenue: number | null;
      netIncome: number | null;
      eps: number | null;
      grossProfit: number | null;
      operatingIncome: number | null;
      researchAndDevelopment: number | null;
      dividendsPerShare: number | null;
    };
    growth: { revenue: number | null; netIncome: number | null };
    balance: { asOf: string; assets: number | null; liabilities: number | null; cash: number | null; equity: number | null } | null;
    sharesOutstanding: { value: number; asOf: string } | null;
    source: string;
  } | null;
  news: { title: string; source: string | null; url: string; publishedAt: string }[] | null;
  sources: { token: string; price: string | null; company: string | null; financials: string | null };
};

export function fetchStockDetail(address: string, opts: ReadOptions = {}) {
  // The first look at a stock gathers several outside sources; later ones come from cache.
  return request<StockDetail>(`/v1/stocks/${address}/detail`, { ...opts, timeoutMs: 45_000 });
}

export function fetchStockChart(address: string, range: ChartRange, opts: ReadOptions = {}) {
  return request<{ range: ChartRange; points: ChartPoint[] | null; summary: RangeSummary | null; source?: ChartSource | null }>(
    `/v1/stocks/${address}/chart?range=${range}`,
    { ...opts, timeoutMs: 30_000 },
  );
}

/** Tokens created and redeemed on Base for one stock (mints and burns), and its net supply change. */
export function fetchStockFlows(address: string, opts: ReadOptions = {}) {
  return request<StockFlows>(`/v1/stocks/${address}/flows`, opts);
}

// ------------------------------------------------------------------ stock page extras

export type PriceAlert = {
  id: string;
  stock: string;
  direction: 'above' | 'below';
  target: number;
  createdAt: string;
  triggeredAt: string | null;
  triggeredPrice: number | null;
};

export type Holder = { address: string; handle: string | null; avatar: string | null; tokens: number; value: number | null };

/** Tells the server this person has the stock open; returns how many are looking right now. */
export function pingStock(address: string, viewer: string, leaving = false) {
  return request<{ watching: number }>(`/v1/stocks/${address}/presence`, { method: 'POST', body: { viewer, leaving }, timeoutMs: 8_000 });
}

export function fetchHolders(address: string, opts: ReadOptions = {}) {
  return request<{ holders: Holder[]; count: number }>(`/v1/stocks/${address}/holders`, { ...opts, timeoutMs: 30_000 });
}

export const fetchAlerts = (stock: string) => request<PriceAlert[]>(`/v1/alerts?stock=${stock}`);
export const createAlert = (body: { stock: string; direction: 'above' | 'below'; target: number }) =>
  request<PriceAlert>('/v1/alerts', { method: 'POST', body });
export const deleteAlert = (id: string) => request<void>(`/v1/alerts/${id}`, { method: 'DELETE' });

// ------------------------------------------------------------------ trading on Base

export type DexMarket = {
  dex: string;
  pair: string;
  liquidityUsd: number;
  priceUsd: number | null;
  volume24hUsd: number | null;
  change24hPct: number | null;
};

export type TradeSide = 'buy' | 'sell';

export type SwapQuote = {
  side: TradeSide;
  /** Base units: USDC (6) for a buy, the stock token for a sell. */
  amountIn: string;
  amountOut: string;
  minOut: string;
  priceImpactPct: number | null;
  gasUsd: number | null;
  venues: string[];
  slippageBps: number;
  /** Which aggregator found the price and builds the swap. Older servers leave it out (Velora). */
  router?: SwapRouter;
  /** US shares aren't trading: the price was checked against the last close (up to 6% allowed, not 3%). */
  marketClosed?: boolean;
} & BuyingPause;

export type WalletCall = { to: string; data: string; value: string };

export const fetchStockMarket = (address: string, opts: ReadOptions = {}) =>
  request<{ market: DexMarket | null }>(`/v1/stocks/${address}/market`, opts).then((r) => r.market);

export const fetchSwapQuote = (address: string, side: TradeSide, amount: string, signal?: AbortSignal, router?: SwapRouter) =>
  request<{ quote: SwapQuote }>(`/v1/stocks/${address}/quote?side=${side}&amount=${amount}${router ? `&router=${router}` : ''}`, {
    signal,
    timeoutMs: 12_000,
  }).then((r) => r.quote);

/**
 * The wallet calls for a swap. They are checked against values built into the app before they go
 * anywhere near the signing step (see swapGuard), so a faulty or hacked server cannot get a bad
 * transaction signed: anything that is not exactly the swap asked for throws and nothing is sent.
 */
export async function fetchSwapCalls(address: string, side: TradeSide, amount: string) {
  const res = await request<{ quote: SwapQuote; calls: WalletCall[] }>(`/v1/stocks/${address}/swap?side=${side}&amount=${amount}`, {
    timeoutMs: 15_000,
  });
  const taker = (await readSecure(ADDRESS_KEY)) ?? (token ? addressFromToken(token) : null);
  assertSafeSwapCalls({ calls: res.calls, quote: res.quote, side, stock: address, amountIn: amount, taker });
  return res;
}

/** USDC and (optionally) one stock's balance for the signed-in wallet, live from Base mainnet. Base units. */
export const fetchWallet = (stock?: string, opts: ReadOptions = {}) =>
  request<{ address: string; usdc: string; stock: string | null }>(`/v1/me/wallet${stock ? `?stock=${stock}` : ''}`, opts);

export type LiveSeries = { dex: string | null; points: ChartPoint[] | null; price: number | null };

/** Last ~2 hours of minute prices on Base, ending with the newest pool price. Null points: no market. */
export const fetchLive = (address: string, signal?: AbortSignal) => request<LiveSeries>(`/v1/stocks/${address}/live`, { signal, timeoutMs: 10_000 });

export type StockTrade = { time: string; side: 'buy' | 'sell'; usd: number; price: number | null; shares: number; trader: string; tx: string };

/** Everyone's latest buys and sells of one stock on Base, newest first. */
export const fetchTrades = (address: string, signal?: AbortSignal) =>
  request<{ dex: string | null; trades: StockTrade[] }>(`/v1/stocks/${address}/trades`, { signal, timeoutMs: 10_000 });

// ------------------------------------------------------------------ boosts

export type BoostPool = {
  poolId: string;
  stock: { address: string; symbol: string | null; name: string | null; icon: string | null };
  sponsor: string;
  /** Bonus as basis points of each seat: 200 = 2%. */
  rateBps: number;
  /** Most bonus one person can earn from this pool, in USDC base units. */
  capPerBuyer: string;
  /** Set when only holders of this token qualify. */
  gate: string | null;
  endsAt: string;
  /** USDC base units still in the pool. */
  remaining: string;
  vestDays: number;
};

export type BoostGrant = {
  poolId: string;
  squadId: string;
  stock: string;
  symbol: string | null;
  decimals: number | null;
  icon: string | null;
  sponsor: string;
  /** Bonus stock in the token's base units. */
  stockAmount: string;
  usdcSpent: string;
  vestsAt: string;
  status: 'locked' | 'vested' | 'forfeited';
};

/** Boost pools a squad can claim right now, optionally for one stock. Empty until a sponsor funds one. */
export function fetchBoosts(stock?: string, opts: ReadOptions = {}) {
  return request<{ pools: BoostPool[] }>(`/v1/boosts${stock ? `?stock=${stock}` : ''}`, { ...opts, timeoutMs: 15_000 });
}

export function fetchWalletBoosts(address: string, opts: ReadOptions = {}) {
  return request<{ boosts: BoostGrant[] }>(`/v1/wallets/${address}/boosts`, { ...opts, timeoutMs: 15_000 });
}

/** Whether bank transfer and card top-ups are switched on for this build of the server. */
export async function fetchOnrampReady() {
  const { ready } = await request<{ ready: boolean }>('/v1/onramp/status');
  return ready;
}

/** A signed checkout link that sends USDC on Base to the signed-in wallet. */
export async function fetchOnrampUrl(method: 'bank' | 'card') {
  const { url } = await request<{ url: string }>(`/v1/onramp/url?method=${method}`);
  return url;
}

// ------------------------------------------------------------------ nearby

export type NearbyPerson = {
  handle: string;
  avatar: string | null;
  /** Rounded to 100 m; positions are snapped to a coarse grid server-side. */
  meters: number;
  squad: { id: string; stock: string; seatsLeft: number; seatPrice: string } | null;
};

export const fetchNearby = (lat: number, lng: number, signal?: AbortSignal) =>
  request<{ people: NearbyPerson[] }>(`/v1/nearby?lat=${lat}&lng=${lng}&radiusKm=25`, { signal }).then((r) => r.people);

export const shareNearby = (lat: number, lng: number) => request<{ visible: boolean }>('/v1/me/nearby', { method: 'PUT', body: { lat, lng } });

export const hideNearby = () => request('/v1/me/nearby', { method: 'DELETE' });

export type AppConfig = {
  squadChainId: number;
  testnet: boolean;
  squad: string | null;
  boost: string | null;
  usdc: string | null;
  /** The one router the squad contract swaps through. */
  router: string | null;
  /** Testnet only: the stand-in token for each stock symbol. */
  testStocks: Record<string, string> | null;
  /** The Allowance contract (sponsored squads), when it is deployed. */
  allowance: string | null;
};

/** Where the squad contracts are: chain, addresses, and (on a testnet) the test tokens. */
export const fetchConfig = () => request<AppConfig>('/v1/config');

// ------------------------------------------------------------------ allowances (sponsored squads)

export type AllowanceStock = { address: string; symbol: string | null; name: string | null; icon: string | null; decimals: number };

/** One person's USDC held for another to invest, with the rules the sponsor set. Amounts are USDC base units. */
export type AllowanceView = {
  grantId: string;
  sponsor: PublicUser;
  member: PublicUser;
  balance: string;
  /** 0 means no limit. */
  weeklyCap: string;
  /** 0 means no limit. */
  perBuyCap: string;
  allowAll: boolean;
  closed: boolean;
  spentThisWeek: string;
  weekStart: string;
  /** Computed with the contract's 7-day reset rule; a very large number when there is no weekly cap. */
  remainingThisWeek: string;
  allowed: { address: string; symbol: string | null; name: string | null; icon: string | null }[];
  pendingRequests: number;
  createdAt: string;
};

export type RequestStatus = 'pending' | 'approved' | 'declined' | 'cancelled';

export type RequestView = {
  requestId: string;
  grantId: string;
  stock: AllowanceStock;
  amount: string;
  status: RequestStatus;
  createdAt: string;
  resolvedAt: string | null;
};

export type BuyView = {
  tx: string;
  stock: AllowanceStock;
  usdcIn: string;
  stockOut: string;
  requestId: string | null;
  at: string;
};

export type AllowanceDetail = AllowanceView & { requests: RequestView[]; buys: BuyView[] };

/** Grants the signed-in wallet funds and grants it receives. */
export const fetchMyAllowances = (opts: ReadOptions = {}) =>
  request<{ sponsored: AllowanceView[]; received: AllowanceView[] }>('/v1/me/allowances', opts);

export const fetchAllowance = (grantId: string, opts: ReadOptions = {}) => request<AllowanceDetail>(`/v1/allowances/${grantId}`, opts);

/** What Squad.fill needs on mainnet: the pot's swap and its price floor, signed by Stokd's quote key. */
export type SquadFill = { squadId: string; quote: SwapQuote; swapData: string; minStockOut: string; poolId: string; deadline: string; signature: string };
export const fetchSquadFill = (squadId: string) => request<SquadFill>(`/v1/squads/${squadId}/fill`, { timeoutMs: 20_000 });

/** `salt`, `deadline` and `signature` are the quote key's signature over the floor, which Allowance.buy requires. */
export type AllowanceSwap = { quote: SwapQuote; swapData: string; minOut: string; salt: string; deadline: string; signature: string };

/**
 * Router calldata for a buy paid from a grant, with the Allowance contract as the beneficiary. Only the
 * grant's member or sponsor may ask. `amount` is USDC base units.
 */
export const fetchAllowanceSwap = (grantId: string, stock: string, amount: string, slippageBps = 100) =>
  request<AllowanceSwap>(`/v1/allowances/${grantId}/swap?stock=${stock}&amount=${amount}&slippageBps=${slippageBps}`, { timeoutMs: 15_000 });

// ------------------------------------------------------------------ ask stokd

export type MixLine = { address: string; symbol: string; name: string; pct: number; reason: string; price: number; change24hPct: number | null };
export type Mix = { title: string; summary: string; budgetUsd: number; lines: MixLine[]; suggestions: string[] };

/** A stock mix for a request. Claude proposes from stocks that trade on Base; the server checks every line. */
export function askStokd(body: { prompt: string; budgetUsd?: number; current?: { address: string; pct: number }[] }) {
  return request<{ mix: Mix }>('/v1/ask', { method: 'POST', body, timeoutMs: 60_000 });
}

// ---------------------------------------------------------------- squad chat

/** One message in a squad's shared thread. `author` is null for Stokd and system notes. */
export type ChatMessage = {
  id: string;
  kind: 'text' | 'stokd' | 'system';
  author: PublicUser | null;
  body: string;
  /** A mix Stokd proposed, same shape as Ask Stokd's. */
  mix: Mix | null;
  replyTo: string | null;
  createdAt: string;
};

/** The squad's thread, oldest first (at most 100). With `after`, only the messages since that id. Members only. */
export function fetchSquadChat(squadId: string, after?: string, signal?: AbortSignal) {
  const q = after ? `?after=${encodeURIComponent(after)}` : '';
  return request<{ messages: ChatMessage[]; members: PublicUser[] }>(`/v1/squads/${squadId}/chat${q}`, { signal });
}

/** Posts to the thread. Returns the stored message, plus Stokd's reply when it was asked. */
export function postSquadChat(squadId: string, text: string, askStokd: boolean) {
  return request<{ messages: ChatMessage[] }>(`/v1/squads/${squadId}/chat`, { method: 'POST', body: { text, askStokd }, timeoutMs: 60_000 });
}

// ---------------------------------------------------------------- stocks not on Base (xStocks, delivered on Solana)

export type XStock = {
  symbol: string;
  name: string;
  mint: string;
  decimals: number;
  logo: string | null;
  price: number | null;
  change24hPct: number | null;
  liquidityUsd: number;
  /** Fees plus price impact of a $25 buy at the last check, in percent. */
  costPct: number | null;
};
export type XQuote = {
  amountIn: string;
  amountOut: string;
  minimumOut: string | null;
  valueOutUsd: number | null;
  feesUsd: number;
  costPct: number | null;
  seconds: number | null;
};
export type XOrder = {
  requestId: string;
  symbol: string;
  mint: string;
  amountIn: string;
  amountOut: string | null;
  status: 'pending' | 'success' | 'failure' | 'refund';
  baseTx: string | null;
  solanaTx: string | null;
  createdAt: string;
  /** The receipt on Base (EAS attestation), once Stokd has written it. Older servers leave these out. */
  attestationUid?: string | null;
  attestationUrl?: string | null;
  /** The Solana token account holding what was delivered, once the delivery was checked. */
  tokenAccount?: string | null;
  route?: string;
  jupiter?: { signature?: string } | null;
};
export type XHolding = { symbol: string; name: string; mint: string; logo: string | null; shares: number; price: number | null; value: number | null };

export async function fetchXStocks() {
  return (await request<{ stocks: XStock[] }>('/v1/xstocks')).stocks;
}
/** `amount` in USDC base units (6 decimals). */
export async function xstockQuote(mint: string, amount: string, signal?: AbortSignal) {
  return (await request<{ quote: XQuote }>(`/v1/xstocks/${mint}/quote?amount=${amount}`, { signal })).quote;
}
export async function linkedSolana() {
  return (await request<{ address: string | null }>('/v1/me/solana')).address;
}
export async function linkSolana(address: string, signature: string) {
  return request<{ address: string }>('/v1/me/solana', { method: 'PUT', body: { address, signature } });
}
/** The wallet calls for a buy: checked by the server to be only Relay's contracts on Base. */
export async function xstockBuy(mint: string, amount: string) {
  return request<{ quote: XQuote; calls: { to: string; data: string; value: string }[]; requestId: string; recipient: string }>(
    `/v1/xstocks/${mint}/buy?amount=${amount}`,
  );
}
export async function recordXOrder(body: { requestId: string; mint: string; amountIn: string; amountOut?: string }) {
  return request<{ requestId: string; status: XOrder['status']; baseTx: string | null; solanaTx: string | null }>('/v1/xstocks/orders', { method: 'POST', body });
}
export async function fetchXOrders() {
  return (await request<{ orders: XOrder[] }>('/v1/me/xstocks/orders')).orders;
}
export async function fetchXHoldings() {
  return request<{ solana: string | null; holdings: XHolding[] }>('/v1/me/xstocks/holdings');
}

/** A website sign-in waiting for this phone: which browser asked. Throws `pairing_expired` when it's gone. */
export function fetchPairing(id: string) {
  return request<{ device: string; createdAt: string; expiresAt: string }>(`/v1/auth/pair/${encodeURIComponent(id)}`);
}

/** Lets that website in as this account. */
export function approvePairing(id: string) {
  return request<{ ok: true }>(`/v1/auth/pair/${encodeURIComponent(id)}/approve`, { method: 'POST', body: {} });
}

/** Turns that website away. */
export function declinePairing(id: string) {
  return request<{ ok: true }>(`/v1/auth/pair/${encodeURIComponent(id)}/decline`, { method: 'POST', body: {} });
}

// ---------------------------------------------------------------- residence and eligibility (Reg S: no US persons)

export type TradeRoute = 'base' | 'squads' | 'xstocks' | 'backpack' | 'ondo' | 'agents';
export type EligibilityReason = 'sign_in' | 'declare' | 'us_person' | 'country' | 'connection';
export type Eligibility = {
  /** May trade on at least the Base route. */
  allowed: boolean;
  reason: EligibilityReason | null;
  /** Declared country of residence. */
  country: string | null;
  /** Where the connection comes from, when the server could tell. */
  ipCountry: string | null;
  /** Confirmed "I am not a US person". */
  declared: boolean;
  routes: Record<TradeRoute, boolean>;
};

type RestrictedListener = (code: string, message: string, path: string) => void;
let restrictedListener: RestrictedListener | null = null;
/** Called on every HTTP 451 (residence_required or region_restricted), before the request throws. */
export function onRestricted(listener: RestrictedListener | null) {
  restrictedListener = listener;
}

export function fetchEligibility(opts: ReadOptions = {}) {
  return request<Eligibility>('/v1/me/eligibility', opts);
}

/** Saves where the person lives with their "not a US person" confirmation. Answers with the new eligibility. */
export async function saveResidence(country: string) {
  const next = await request<Eligibility>('/v1/me/residence', { method: 'PUT', body: { country, notUsPerson: true } });
  setCached('me:eligibility', next);
  const me = getCached<User>('me');
  if (me) {
    const user = { ...me, country: next.country };
    setCached('me', user);
    await rememberUser(user);
  }
  return next;
}

// ---------------------------------------------------------------- equivalents (another issuer's 1:1 token on Solana)

/** One equivalent as the server offers it (apps/backend/src/equivalents/index.ts). */
export type Equivalent = StockEquivalent & {
  issuerName: string;
  /** 1: pay on Base. 2: pay on Base, then approve the Solana step on this phone (Ondo). */
  signatures: 1 | 2;
  hours: '24/5' | '24/7';
  tradingOpen: boolean;
  opensAt: string | null;
  sharesPerToken: number | null;
  referenceSource: string | null;
  checkedAt: string | null;
};
export type OndoMarket = { open: boolean; session: string; opensAt: string | null; source: 'schedule' | 'jupiter'; checkedAt: string | null };
/** A quote: Relay's (one step) or the Ondo route's (bridge, then Jupiter), with `bridgedUsdc` and `router`. */
/** marketClosed: US shares aren't trading, so the price was checked against the last close (up to 6%, not 3%). */
/** buyingPaused: Stokd isn't taking buys over a weekend or US market holiday; buyingResumesAt is when it opens again. */
/** Where US shares are in their trading week. Tokens trade around the clock; the shares behind them don't. */
export type MarketSession = 'regular' | 'pre' | 'after' | 'overnight' | 'weekend' | 'holiday';
/** market.endsAt: when the session next changes; market.opensAt: when regular hours next open (null while open). */
export type BuyingPause = {
  buyingPaused?: boolean;
  buyingResumesAt?: string | null;
  market?: { session: MarketSession; endsAt: string | null; opensAt: string | null };
};
export type EquivalentQuote = XQuote & { bridgedUsdc?: string; router?: string; marketClosed?: boolean } & BuyingPause;

/** When buying opens again after a pause, in the viewer's own time zone ("Monday 10:00 AM"). */
export const resumeTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString(undefined, { weekday: 'long', hour: 'numeric', minute: '2-digit' }) : 'Monday 4:00 AM New York time';
export type EquivalentStage = 'bridging' | 'awaiting_signature' | 'swapping' | 'done' | 'failed' | 'returning' | 'returned';
export type EquivalentOrder = {
  requestId: string;
  symbol: string;
  mint: string;
  issuer: string;
  route: string;
  stage: EquivalentStage | null;
  origin: 'phone' | 'web';
  status: XOrder['status'];
  amountIn: string;
  amountOut: string | null;
  baseTx: string | null;
  solanaTx: string | null;
  bridgeTx: string | null;
  returnTx: string | null;
  recipient: string | null;
  error: { code: string; message: string; at: string } | null;
  /** An Ondo order waiting for this phone to approve the Solana step. */
  needsPhone: boolean;
  attestationUid: string | null;
  createdAt: string;
  updatedAt: string;
};
export type OndoSwap = {
  requestId: string;
  transaction: string;
  jupiterRequestId: string;
  inAmount: string;
  outAmount: string;
  router: string;
  valueOutUsd: number | null;
  costPct: number | null;
  equivalent: Equivalent;
};
type Calls = { to: string; data: string; value: string }[];

export async function fetchEquivalent(mint: string) {
  return request<{ equivalent: Equivalent; ondo: OndoMarket }>(`/v1/equivalents/${mint}`);
}
/** `amount` in USDC base units (6 decimals). */
export async function equivalentQuote(mint: string, amount: string, signal?: AbortSignal) {
  return (await request<{ quote: EquivalentQuote }>(`/v1/equivalents/${mint}/quote?amount=${amount}`, { signal })).quote;
}
/** One-step (Relay) buy: the wallet calls, checked by the server to be only Relay's contracts on Base. */
export async function equivalentBuy(mint: string, amount: string) {
  return request<{ quote: XQuote; calls: Calls; requestId: string; recipient: string }>(`/v1/equivalents/${mint}/buy?amount=${amount}`);
}
export async function recordEquivalentOrder(body: { requestId: string; mint: string; amountIn: string; amountOut?: string }) {
  return request<{ requestId: string; status: XOrder['status']; baseTx: string | null; solanaTx: string | null }>('/v1/equivalents/orders', {
    method: 'POST',
    body: { ...body, origin: 'phone' },
  });
}
/** Ondo, step 1: the Base calls that move the USDC to this wallet's Solana address. The order exists from here. */
export async function startOndo(mint: string, amount: string) {
  return request<{ requestId: string; calls: Calls; quote: EquivalentQuote; recipient: string }>(`/v1/equivalents/${mint}/ondo`, {
    method: 'POST',
    body: { amount, origin: 'phone' },
  });
}
export async function fetchEquivalentOrders(pendingOnly = false) {
  return (await request<{ orders: EquivalentOrder[] }>(`/v1/me/equivalents/orders${pendingOnly ? '?pending=1' : ''}`)).orders;
}
export async function fetchEquivalentOrder(requestId: string) {
  return (await request<{ order: EquivalentOrder }>(`/v1/me/equivalents/orders/${requestId}`)).order;
}
/** Ondo, step 2: a fresh Jupiter order for this phone's Solana key to sign. */
export async function ondoSwap(requestId: string) {
  return request<OndoSwap>(`/v1/me/equivalents/orders/${requestId}/swap`);
}
/** Ondo, step 3: the signed order, executed through Jupiter. */
export async function submitOndoSwap(requestId: string, signedTransaction: string, jupiterRequestId: string) {
  return request<{ order: EquivalentOrder; outcome: 'done' | 'expired' | 'failed' }>(`/v1/me/equivalents/orders/${requestId}/swap`, {
    method: 'POST',
    body: { signedTransaction, jupiterRequestId },
  });
}
/** Bringing an Ondo order's USDC back to Base: the transaction for this phone's Solana key. */
export async function ondoReturn(requestId: string) {
  return request<{ transaction: string; returnRequestId: string; amount: string; toBase: string }>(`/v1/me/equivalents/orders/${requestId}/return`);
}
export async function submitOndoReturn(requestId: string, signedTransaction: string) {
  return (await request<{ order: EquivalentOrder }>(`/v1/me/equivalents/orders/${requestId}/return`, { method: 'POST', body: { signedTransaction } })).order;
}
/** Every issuer's equivalents held at the linked Solana address. */
export async function fetchEquivalentHoldings() {
  return request<{ solana: string | null; holdings: (XHolding & { issuer: string; issuerName: string; ticker: string })[] }>('/v1/me/equivalents/holdings');
}
