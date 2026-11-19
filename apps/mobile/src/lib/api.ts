import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { AppState } from 'react-native';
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
const TOKEN_KEY = 'stokd.session';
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

async function send<T>(path: string, init: RequestInit) {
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
  const res = await request<Session & { token: string }>('/v1/auth/verify', {
    method: 'POST',
    body: { message, signature },
  });
  return startSession(res);
}

/** Keeps a fresh session from the server: token, address and profile, in memory and the keychain. */
async function startSession(res: Session & { token: string }): Promise<Session> {
  token = res.token;
  // Another wallet may have been signed in on this phone before; none of its data carries over.
  forgetAccount();
  if (res.user) setCached('me', res.user);
  await Promise.all([
    SecureStore.setItemAsync(TOKEN_KEY, res.token, KEYCHAIN),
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
  const res = await request<Session & { token: string }>('/v1/auth/passkey/login/verify', { method: 'POST', body: { response } });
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
 * Swaps the session for a fresh 30-day one, so opening the app at least once a month keeps you
 * signed in for good. Also re-saves it with the current keychain setting. Failures are ignored:
 * the old token still works until it expires.
 */
async function refreshSession() {
  try {
    const res = await request<{ token: string; address: string }>('/v1/auth/refresh', { method: 'POST' });
    token = res.token;
    await SecureStore.setItemAsync(TOKEN_KEY, res.token, KEYCHAIN);
    await SecureStore.setItemAsync(ADDRESS_KEY, res.address, KEYCHAIN);
  } catch (err) {
    console.warn('[session] could not refresh the session:', err instanceof Error ? err.message : err);
  }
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

export async function saveProfile(profile: { handle: string; avatar: string; country: string; emailProof?: string }) {
  const { user } = await request<{ user: User }>('/v1/me', { method: 'PUT', body: profile });
  setCached('me', user);
  await rememberUser(user);
  return user;
}

/**
 * Signs out: first asks the server to end every session of this wallet (best effort, a few seconds at
 * most; offline or an already-rejected token is fine), then forgets the session on this device.
 */
export async function signOut() {
  const current = token ?? (await SecureStore.getItemAsync(TOKEN_KEY, KEYCHAIN).catch(() => null));
  const pushToken = await SecureStore.getItemAsync(PUSH_TOKEN_KEY, KEYCHAIN).catch(() => null);
  if (current && pushToken) {
    // Stop this phone's pushes for the account first, while the session is still good: logout ends it.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3_000);
    await fetch(`${API_URL}/v1/me/push-tokens/${encodeURIComponent(pushToken)}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${current}` },
      signal: controller.signal,
    })
      .catch(() => {})
      .finally(() => clearTimeout(timer));
  }
  if (current) {
    // A plain fetch, not request(): no retry queue, no recursion into signOut on a 401.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4_000);
    await fetch(`${API_URL}/v1/auth/logout`, {
      method: 'POST',
      headers: { authorization: `Bearer ${current}` },
      signal: controller.signal,
    })
      .catch(() => {})
      .finally(() => clearTimeout(timer));
  }
  token = null;
  forgetAccount();
  await Promise.all([TOKEN_KEY, ADDRESS_KEY, USER_KEY, PUSH_TOKEN_KEY].map((key) => SecureStore.deleteItemAsync(key)));
  // An alert-switch change that never reached the server belongs to this account; don't send it for the next one.
  await AsyncStorage.removeItem('stokd.prefs.pending').catch(() => {});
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
  user: PublicUser & { country: string | null; joinedAt: string };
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

export function fetchPortfolio(handle: string, opts: ReadOptions = {}) {
  return request<Portfolio>(`/v1/users/${encodeURIComponent(handle)}/portfolio`, opts);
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
  price: { value: string; updatedAt: string; change24hPct: number | null; spark: number[] | null } | null;
  /** Where it can be bought on Base right now; null means there is no market yet. */
  market?: DexMarket | null;
  openSquads: number;
  /** USDC base units already committed across open squads. */
  stacked: string;
  filledSquads: number;
  /** USDC base units bought through filled squads, all time. */
  bought: string;
  holders: number;
};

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
  /** Chainlink NAV. Null for stocks without a feed or a published NAV. */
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
  chart: { range: ChartRange; points: ChartPoint[] | null };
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
  return request<{ range: ChartRange; points: ChartPoint[] | null; summary: RangeSummary | null }>(
    `/v1/stocks/${address}/chart?range=${range}`,
    { ...opts, timeoutMs: 30_000 },
  );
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
};

export type WalletCall = { to: string; data: string; value: string };

export const fetchStockMarket = (address: string, opts: ReadOptions = {}) =>
  request<{ market: DexMarket | null }>(`/v1/stocks/${address}/market`, opts).then((r) => r.market);

export const fetchSwapQuote = (address: string, side: TradeSide, amount: string, signal?: AbortSignal) =>
  request<{ quote: SwapQuote }>(`/v1/stocks/${address}/quote?side=${side}&amount=${amount}`, { signal, timeoutMs: 12_000 }).then((r) => r.quote);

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
