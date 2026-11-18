import { router } from 'expo-router';
import { useEffect } from 'react';

/**
 * Where a tapped push takes you. The server puts `kind` in the notification's data; anything it
 * does not recognise is ignored. Needs expo-notifications in the build; on a build without it this
 * does nothing rather than crash, like Face ID in lib/unlock.
 */
type PushData = { kind?: string; grantId?: string | number; requestId?: string | number; squadId?: string | number };

type PushRoute =
  | { pathname: '/sponsor/[grantId]'; params: { grantId: string } }
  | { pathname: '/squad/[id]/chat'; params: { id: string } };

type Response = { notification: { request: { content: { data?: Record<string, unknown> | null } } } };
type Notifications = {
  addNotificationResponseReceivedListener: (listener: (r: Response) => void) => { remove: () => void };
  getLastNotificationResponseAsync?: () => Promise<Response | null>;
};

let mod: Notifications | null | undefined;

function load(): Notifications | null {
  if (mod !== undefined) return mod;
  try {
    mod = require('expo-notifications') as Notifications;
  } catch {
    mod = null;
  }
  return mod;
}

/** The screen a notification's data points at, or null. */
export function routeForPush(data: PushData | null | undefined): PushRoute | null {
  if (!data) return null;
  if (data.kind === 'allowance_request' && data.grantId != null) return { pathname: '/sponsor/[grantId]', params: { grantId: String(data.grantId) } };
  if (data.kind === 'squad_chat' && data.squadId != null) return { pathname: '/squad/[id]/chat', params: { id: String(data.squadId) } };
  return null;
}

function open(r: Response | null) {
  const to = routeForPush(r?.notification.request.content.data as PushData | undefined);
  if (to) router.push(to);
}

/** Opens the right screen when a push is tapped, including the one that launched the app. Pass `ready` once the navigator is mounted. */
export function usePushTaps(ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    const n = load();
    if (!n) return;
    n.getLastNotificationResponseAsync?.().then(open).catch(() => {});
    const sub = n.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, [ready]);
}
