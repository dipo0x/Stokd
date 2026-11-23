import { useCallback, useSyncExternalStore } from 'react';
import { Alert } from 'react-native';

import { fetchEligibility, onRestricted, type Eligibility, type EligibilityReason, type TradeRoute } from './api';
import { load, prefetch, useQuery, type Query } from './cache';
import { t } from './i18n';

/**
 * Who may trade, as the server decides it (backend geo/eligibility.ts). US persons and sanctioned countries
 * never trade on Stokd. The server refuses every trade it builds with HTTP 451; this file is the app's side:
 * a cached eligibility read so a Buy button can open the residence sheet or show a calm notice before any
 * call is built, and the global answer to a 451 that still gets through.
 */

const MINUTE = 60_000;

export const eligibilityQuery = (): Query<Eligibility> => ({
  key: 'me:eligibility',
  staleMs: 5 * MINUTE,
  fetch: (priority, signal) => fetchEligibility({ priority, signal }),
});

export type Blocked = Exclude<EligibilityReason, 'declare' | 'sign_in'>;

/** Why this person can't use `route` right now (null: they can, or it isn't known yet and the server will say). */
export function reasonFor(e: Eligibility | undefined, route: TradeRoute): EligibilityReason | null {
  if (!e) return null;
  if (!e.country || !e.declared) return 'declare';
  if (e.routes[route]) return null;
  // The server reports one reason (for Base); a route closed on its own is closed where they live or connect.
  return e.reason && e.reason !== 'declare' ? e.reason : e.ipCountry && e.ipCountry !== e.country ? 'connection' : 'country';
}

export const isBlocked = (r: EligibilityReason | null): r is Blocked => r === 'us_person' || r === 'country' || r === 'connection';

export const blockedText = (r: Blocked) => (r === 'connection' ? t('residence.blocked.connection') : t('residence.blocked.country'));

// ---------------------------------------------------------------- the residence sheet, opened from anywhere

type SheetState = { open: boolean; then?: () => void };
let sheet: SheetState = { open: false };
const sheetListeners = new Set<() => void>();
const setSheet = (next: SheetState) => {
  sheet = next;
  sheetListeners.forEach((l) => l());
};

/** Opens the residence sheet. `then` runs once the person has saved and may trade. */
export function openResidence(then?: () => void) {
  setSheet({ open: true, then });
}

export function closeResidence() {
  setSheet({ open: false });
}

export function useResidenceSheet() {
  return useSyncExternalStore(
    (l) => {
      sheetListeners.add(l);
      return () => sheetListeners.delete(l);
    },
    () => sheet,
  );
}

function showBlocked(message: string) {
  Alert.alert(t('residence.blocked.title'), message);
}

/**
 * Call before building any trade. True: go ahead. False: the residence sheet or the blocked notice is showing
 * instead. When eligibility can't be read (offline), it says yes and leaves the decision to the server.
 */
export async function ensureCanTrade(route: TradeRoute = 'base', then?: () => void): Promise<boolean> {
  const e = await prefetch(eligibilityQuery(), 'now');
  const r = reasonFor(e, route);
  if (r === 'declare') {
    openResidence(then);
    return false;
  }
  if (isBlocked(r)) {
    showBlocked(blockedText(r));
    return false;
  }
  return true;
}

/**
 * For a screen with trade buttons: `blocked` replaces the buttons with a notice, `run` wraps a button's action
 * so it opens the residence sheet first when the person hasn't confirmed yet (then carries on).
 */
export function useTradeGate(route: TradeRoute = 'base') {
  const { data } = useQuery(eligibilityQuery());
  const reason = reasonFor(data, route);
  const run = useCallback(
    async (action: () => void) => {
      if (await ensureCanTrade(route, action)) action();
    },
    [route],
  );
  return { reason, blocked: isBlocked(reason) ? reason : null, run, eligibility: data };
}

// A 451 from any request: re-read eligibility, then open the sheet or say why.
onRestricted((code, message, path) => {
  void load(eligibilityQuery()).catch(() => {});
  // The residence sheet shows its own answer to its own save.
  if (path.startsWith('/v1/me/residence')) return;
  if (code === 'residence_required') openResidence();
  else showBlocked(message);
});
