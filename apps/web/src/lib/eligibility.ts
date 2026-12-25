'use client';

import { useQuery } from '@tanstack/react-query';
import { useCallback, useSyncExternalStore } from 'react';

import { fetchEligibility, sessionEpoch, type Eligibility, type EligibilityReason, type TradeRoute } from './api';
import { useAuth } from './auth';
import { translate } from './i18n';

/**
 * Who may trade, as the server decides it (backend geo/eligibility.ts). US persons and sanctioned countries
 * never trade on Stokd. The server refuses every trade it builds with HTTP 451; this file is the dashboard's
 * side: a cached eligibility read so a Buy button can open the residence dialog or show a calm notice before
 * any call is built. components/Residence.tsx draws the dialog and answers 451s that still get through.
 */

export const ELIGIBILITY_KEY = ['eligibility'] as const;
const FRESH_MS = 60_000;

/** The last answer, for ensureCanTrade; tied to the session it was read with, so another account never sees it. */
let last: { at: number; data: Eligibility; session: number } | null = null;
/** Reads eligibility and remembers it for ensureCanTrade. */
export async function loadEligibility(): Promise<Eligibility> {
  const session = sessionEpoch();
  const data = await fetchEligibility();
  last = { at: Date.now(), data, session };
  return data;
}
export function rememberEligibility(data: Eligibility | null) {
  last = data ? { at: Date.now(), data, session: sessionEpoch() } : null;
}

export type Blocked = Exclude<EligibilityReason, 'declare' | 'sign_in'>;

/** Why this person can't use `route` right now (null: they can, or it isn't known yet and the server will say). */
export function reasonFor(e: Eligibility | undefined | null, route: TradeRoute): EligibilityReason | null {
  if (!e) return null;
  if (!e.country || !e.declared) return 'declare';
  if (e.routes[route]) return null;
  // The server reports one reason (for Base); a route closed on its own is closed where they live or connect.
  return e.reason && e.reason !== 'declare' ? e.reason : e.ipCountry && e.ipCountry !== e.country ? 'connection' : 'country';
}

export const isBlocked = (r: EligibilityReason | null): r is Blocked => r === 'us_person' || r === 'country' || r === 'connection';

export const blockedText = (r: Blocked) => translate(r === 'connection' ? 'residence.blocked.connection' : 'residence.blocked.country');

// ---------------------------------------------------------------- the dialog, opened from anywhere

export type DialogState = { mode: 'closed' } | { mode: 'residence'; then?: () => void } | { mode: 'blocked'; message: string };
let dialog: DialogState = { mode: 'closed' };
const listeners = new Set<() => void>();
function setDialog(next: DialogState) {
  dialog = next;
  listeners.forEach((l) => l());
}

/** Opens the residence dialog. `then` runs once the person has saved and may trade. */
export const openResidence = (then?: () => void) => setDialog({ mode: 'residence', then });
export const showBlocked = (message: string) => setDialog({ mode: 'blocked', message });
export const closeDialog = () => setDialog({ mode: 'closed' });

export function useDialog() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => dialog,
    () => dialog,
  );
}

/**
 * Call before building any trade. True: go ahead. False: the residence dialog or the blocked notice is showing
 * instead. When eligibility can't be read, it says yes and leaves the decision to the server (which answers 451).
 */
export async function ensureCanTrade(route: TradeRoute = 'base', then?: () => void): Promise<boolean> {
  let e: Eligibility | null = last && last.session === sessionEpoch() && Date.now() - last.at < FRESH_MS ? last.data : null;
  if (!e) e = await loadEligibility().catch(() => null);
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

export function useEligibility() {
  const { status, address } = useAuth();
  return useQuery({ queryKey: [...ELIGIBILITY_KEY, address?.toLowerCase() ?? null], queryFn: loadEligibility, enabled: status === 'in', staleTime: FRESH_MS });
}

/**
 * For a panel with trade buttons: `blocked` replaces the buttons with a notice, `run` wraps a button's action
 * so it opens the residence dialog first when the person hasn't confirmed yet (then carries on).
 */
export function useTradeGate(route: TradeRoute = 'base') {
  const { data } = useEligibility();
  const reason = reasonFor(data, route);
  const run = useCallback(
    async (action: () => void) => {
      if (await ensureCanTrade(route, action)) action();
    },
    [route],
  );
  return { reason, blocked: isBlocked(reason) ? reason : null, run, eligibility: data };
}
