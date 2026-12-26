import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { getPushPrefs, hasSession, registeredPushToken, registerPushToken, savePushPrefs, unregisterPushToken } from './api';
import { t } from './i18n';

/**
 * Push notifications. Permission is never asked on launch: the system prompt shows the first time
 * someone joins or creates a squad, or turns an alert switch on in Settings, and only while the
 * answer is still undecided, so a "Don't allow" is never asked about again. Once allowed, every
 * launch quietly re-registers the token (it can change). A build without the native module (one
 * made before expo-notifications was added) does nothing rather than crash, like Face ID in lib/unlock.
 */
type PushData = { kind?: string; grantId?: string | number; requestId?: string | number; squadId?: string | number; mint?: string };

type PushRoute =
  | { pathname: '/sponsor/[grantId]'; params: { grantId: string } }
  | { pathname: '/squad/[id]/chat'; params: { id: string } }
  | { pathname: '/stock/[address]'; params: { address: string; order: string } }
  | { pathname: '/activity' }
  | { pathname: '/security' };

type NotificationsModule = typeof import('expo-notifications');
type Response = import('expo-notifications').NotificationResponse;

/** Where the Settings switches are saved. */
export const PREFS_KEY = 'stokd.prefs';
/** Set while a switch change has not reached the server yet; the next sync sends it. */
const PENDING_KEY = 'stokd.prefs.pending';
export type AlertPrefs = { squadAlerts: boolean; boostAlerts: boolean };
export const DEFAULT_PREFS: AlertPrefs = { squadAlerts: true, boostAlerts: true };

/** Android channel the server's pushes land in (Expo sends to "default" when none is named). */
const CHANNEL = 'default';

let mod: NotificationsModule | null | undefined;

function load(): NotificationsModule | null {
  if (mod !== undefined) return mod;
  try {
    mod = require('expo-notifications') as NotificationsModule;
    // A push that arrives while Stokd is open still shows as a banner.
    mod.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
  } catch {
    mod = null;
  }
  return mod;
}

// The foreground banner handler goes in before any push can arrive.
load();

function isPhysicalDevice() {
  try {
    return (require('expo-device') as typeof import('expo-device')).isDevice;
  } catch {
    return false;
  }
}

export async function readAlertPrefs(): Promise<AlertPrefs> {
  try {
    const raw = await AsyncStorage.getItem(PREFS_KEY);
    return { ...DEFAULT_PREFS, ...(raw ? (JSON.parse(raw) as Partial<AlertPrefs>) : {}) };
  } catch {
    return DEFAULT_PREFS;
  }
}

/** Bumped by every local change, so a server answer that started before it never overwrites it. */
let prefsVersion = 0;

const onlyPrefs = (p: AlertPrefs): AlertPrefs => ({ squadAlerts: !!p.squadAlerts, boostAlerts: !!p.boostAlerts });

/**
 * Saves the switches on this phone, then tells the server what changed (best effort). If the server
 * can't be reached the change stays marked and the next sync sends it.
 */
export async function saveAlertPrefs(next: AlertPrefs, changed: Partial<AlertPrefs>) {
  const version = ++prefsVersion;
  await AsyncStorage.multiSet([
    [PREFS_KEY, JSON.stringify(next)],
    [PENDING_KEY, '1'],
  ]).catch(() => {});
  try {
    await savePushPrefs(changed);
    // A newer change may still be on its way; only that one clears the mark.
    if (version === prefsVersion) await AsyncStorage.removeItem(PENDING_KEY).catch(() => {});
  } catch {
    // Offline, or a server without push preferences: kept locally, sent on the next sync.
  }
}

/**
 * The switches that decide this phone: a change made here that hasn't reached the server is sent
 * first; otherwise the server's copy wins, so a choice made on another phone carries over. Without
 * the server (offline, or a backend that predates push preferences) the local copy stands.
 */
async function effectivePrefs(): Promise<AlertPrefs> {
  const local = await readAlertPrefs();
  const version = prefsVersion;
  const pending = await AsyncStorage.getItem(PENDING_KEY).catch(() => null);
  try {
    if (pending) {
      await savePushPrefs(onlyPrefs(local));
      if (version === prefsVersion) await AsyncStorage.removeItem(PENDING_KEY).catch(() => {});
      return local;
    }
    const server = onlyPrefs(await getPushPrefs());
    if (version !== prefsVersion) return readAlertPrefs();
    if (server.squadAlerts !== local.squadAlerts || server.boostAlerts !== local.boostAlerts) {
      await AsyncStorage.setItem(PREFS_KEY, JSON.stringify(server)).catch(() => {});
    }
    return server;
  } catch {
    return local;
  }
}

/** The Expo push token, or null when there is no permission, no device, or no EAS project. */
async function expoPushToken(n: NotificationsModule, ask: boolean): Promise<string | null> {
  if (!isPhysicalDevice()) return null;
  // Android 13+ only shows the prompt once a channel exists.
  if (Platform.OS === 'android') {
    await n.setNotificationChannelAsync(CHANNEL, { name: t('push.channel'), importance: n.AndroidImportance.HIGH });
  }
  let perm = await n.getPermissionsAsync();
  // Only an undecided answer is asked about; a denial stays a denial until changed in system settings.
  if (!perm.granted && ask && perm.status === 'undetermined' && perm.canAskAgain) {
    perm = await n.requestPermissionsAsync();
  }
  if (!perm.granted) return null;
  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) {
    console.warn('[push] no EAS projectId in the app config: cannot get an Expo push token');
    return null;
  }
  return (await n.getExpoPushTokenAsync({ projectId })).data;
}

/** Token registered with the server during this run, so repeat syncs don't post it again. */
let sentThisRun: string | null = null;
let running: Promise<void> | null = null;

/**
 * Brings the server in line with this phone: registers the push token while any alert is on,
 * removes it when both are off. `ask` allows the system prompt (only if never answered).
 * Never throws; a failure is retried on the next sync.
 */
export function syncPush(opts: { ask?: boolean } = {}): Promise<void> {
  const next = (running ?? Promise.resolve()).then(() => doSync(opts.ask ?? false)).catch((err) => {
    console.warn('[push] sync failed:', err instanceof Error ? err.message : err);
  });
  running = next;
  return next;
}

async function doSync(ask: boolean) {
  const n = load();
  if (!n || Platform.OS === 'web' || !(await hasSession())) return;
  const prefs = await effectivePrefs();
  const wanted = prefs.squadAlerts || prefs.boostAlerts;
  const registered = await registeredPushToken();

  if (!wanted) {
    if (registered) await unregisterPushToken(registered);
    sentThisRun = null;
    return;
  }
  const pushToken = await expoPushToken(n, ask);
  if (!pushToken) return;
  if (registered && registered !== pushToken) await unregisterPushToken(registered).catch(() => {});
  if (pushToken === sentThisRun && pushToken === registered) return;
  await registerPushToken(pushToken, Platform.OS === 'ios' ? 'ios' : 'android');
  sentThisRun = pushToken;
}

/** Signed-in screens call this once: re-registers silently if allowed, and again whenever the token rolls. */
export function usePushRegistration() {
  useEffect(() => {
    const n = load();
    if (!n) return;
    void syncPush();
    const sub = n.addPushTokenListener(() => {
      sentThisRun = null;
      void syncPush();
    });
    return () => sub.remove();
  }, []);
}

/** The screen a notification's data points at, or null. */
export function routeForPush(data: PushData | null | undefined): PushRoute | null {
  if (!data) return null;
  if (data.kind === 'allowance_request' && data.grantId != null) return { pathname: '/sponsor/[grantId]', params: { grantId: String(data.grantId) } };
  if (data.kind === 'squad_chat' && data.squadId != null) return { pathname: '/squad/[id]/chat', params: { id: String(data.squadId) } };
  // An Ondo purchase whose USDC reached Solana: open its token page on the order, ready to approve.
  if (data.kind === 'ondo_sign' && typeof data.mint === 'string' && typeof data.requestId === 'string') {
    return { pathname: '/stock/[address]', params: { address: data.mint, order: data.requestId } };
  }
  // Money or a stock arrived in (or left) the wallet: the activity list shows it.
  if (data.kind === 'wallet_moved') return { pathname: '/activity' };
  // A security alert (a sign-in, a changed PIN, a new delivery address): the security screen, to check it or lock.
  if (data.kind === 'security') return { pathname: '/security' };
  return null;
}

function open(n: NotificationsModule, r: Response | null) {
  if (!r) return;
  const to = routeForPush(r.notification.request.content.data as PushData | undefined);
  // Handled once: a later relaunch must not reopen the same screen.
  n.clearLastNotificationResponse();
  if (to) router.push(to);
}

/** Opens the right screen when a push is tapped, including the one that launched the app. Pass `ready` once the navigator is mounted. */
export function usePushTaps(ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    const n = load();
    if (!n) return;
    n.getLastNotificationResponseAsync()
      .then((r) => open(n, r))
      .catch(() => {});
    const sub = n.addNotificationResponseReceivedListener((r) => open(n, r));
    return () => sub.remove();
  }, [ready]);
}
