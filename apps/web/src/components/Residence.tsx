'use client';

import './residence.css';

import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

import { Icon } from '@/components/Icon';
import { ApiError, RESTRICTED, saveResidence, type RestrictedDetail } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { browserCountry, cachedCountry, countries, countryByCode, detectCountry, isRestricted } from '@/lib/countries';
import {
  blockedText,
  closeDialog,
  ELIGIBILITY_KEY,
  isBlocked,
  openResidence,
  reasonFor,
  rememberEligibility,
  showBlocked,
  useDialog,
  useEligibility,
  type Blocked,
} from '@/lib/eligibility';
import { useT } from '@/lib/i18n';

/**
 * Mounted once in the app shell: the "Where do you live?" dialog (opened by any Buy button, a 451 from the
 * server, or Settings) and the "Trading isn't available" message.
 */
export function ResidenceHost() {
  const dialog = useDialog();
  const qc = useQueryClient();

  // A 451 from any request: re-read eligibility, then open the dialog or say why.
  useEffect(() => {
    const on = (e: Event) => {
      const { code, message, path } = (e as CustomEvent<RestrictedDetail>).detail;
      rememberEligibility(null);
      void qc.invalidateQueries({ queryKey: ELIGIBILITY_KEY });
      // The dialog shows its own answer to its own save.
      if (path.startsWith('/v1/me/residence')) return;
      if (code === 'residence_required') openResidence();
      else showBlocked(message);
    };
    window.addEventListener(RESTRICTED, on);
    return () => window.removeEventListener(RESTRICTED, on);
  }, [qc]);

  useEffect(() => {
    if (dialog.mode === 'closed') return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeDialog();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dialog.mode]);

  if (dialog.mode === 'closed' || typeof document === 'undefined') return null;
  return createPortal(
    <div className="modal" onClick={closeDialog}>
      <div className="card modal-box" role="dialog" aria-modal="true" aria-labelledby="res-title" style={{ padding: 24 }} onClick={(e) => e.stopPropagation()}>
        {dialog.mode === 'blocked' ? <BlockedMessage message={dialog.message} /> : <ResidenceForm then={dialog.then} />}
      </div>
    </div>,
    document.body,
  );
}

function BlockedMessage({ message }: { message: string }) {
  const t = useT();
  return (
    <>
      <div id="res-title" className="t" style={{ fontSize: 20 }}>{t('residence.blocked.title')}</div>
      <div className="res-why">{message}</div>
      <div className="res-why">{t('residence.blocked.note')}</div>
      <div className="res-actions" style={{ marginTop: 18 }}>
        <button className="btn" onClick={closeDialog} autoFocus>{t('residence.blocked.ok')}</button>
      </div>
    </>
  );
}

function ResidenceForm({ then }: { then?: () => void }) {
  const t = useT();
  const qc = useQueryClient();
  const { user, address } = useAuth();
  const current = useEligibility().data;
  const [country, setCountry] = useState(() => (current?.country ?? user?.country ?? cachedCountry()?.code ?? browserCountry()?.code ?? '').toUpperCase());
  const [checked, setChecked] = useState(false);
  const [countryTouched, setCountryTouched] = useState(false);
  const saved = current?.country ?? user?.country;
  // No declared country: guess from the connection (like the app), unless the person already picked one.
  useEffect(() => {
    if (saved || countryTouched) return;
    let cancelled = false;
    void detectCountry().then((found) => {
      if (!cancelled && found) setCountry(found.code);
    });
    return () => {
      cancelled = true;
    };
  }, [saved, countryTouched]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const restricted = !!country && isRestricted(country);

  const save = async () => {
    if (!country || !checked || restricted) return;
    setSaving(true);
    setError(null);
    try {
      const next = await saveResidence(country);
      rememberEligibility(next);
      qc.setQueryData([...ELIGIBILITY_KEY, address?.toLowerCase() ?? null], next);
      const r = reasonFor(next, 'base');
      if (isBlocked(r)) {
        setError(blockedText(r));
        return;
      }
      closeDialog();
      then?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('residence.failed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div id="res-title" className="t" style={{ fontSize: 20 }}>{t('residence.title')}</div>
      <div className="res-why">{t('residence.why')}</div>
      <div className="res-form">
        <label className="field">
          {t('residence.country')}
          <select
            className="input"
            value={country}
            onChange={(e) => {
              if (e.target.value !== country) setChecked(false);
              setCountry(e.target.value);
              setCountryTouched(true);
              setError(null);
            }}
          >
            <option value="" disabled>{t('residence.choose')}</option>
            {countries.map((c) => (
              <option key={c.code} value={c.code}>{c.name}</option>
            ))}
          </select>
          {restricted && <span className="res-down">{t('residence.countryBlocked')}</span>}
        </label>
        <label className="res-check">
          <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} disabled={restricted} />
          <span>{t('residence.confirm')}</span>
        </label>
        {error && <div className="err" style={{ marginTop: 0 }}>{error}</div>}
        <div className="res-actions">
          <button className="btn ghost" onClick={closeDialog}>{t('residence.cancel')}</button>
          <button className="btn" onClick={save} disabled={!country || !checked || restricted || saving}>
            {saving ? t('residence.saving') : t('residence.save')}
          </button>
        </div>
      </div>
    </>
  );
}

/** Stands in for Buy buttons when this person can't trade where they live or connect from. Prices stay. */
export function TradeBlocked({ reason, style }: { reason: Blocked; style?: React.CSSProperties }) {
  const t = useT();
  return (
    <div className="res-blocked" role="status" style={style}>
      <span className="ic"><Icon name="globe" size={18} /></span>
      <div>
        <div className="t">{blockedText(reason)}</div>
        <div className="s">{t('residence.blocked.note')}</div>
      </div>
    </div>
  );
}

/** Settings > Account: the declared country with its status, and a way to change it. */
export function ResidenceLine({ Line }: { Line: (p: { k: string; sub?: string; children: React.ReactNode }) => React.ReactElement }) {
  const t = useT();
  const { data } = useEligibility();
  const reason = reasonFor(data, 'base');
  const sub = !data
    ? undefined
    : reason === 'connection'
      ? t('residence.settings.connection')
      : isBlocked(reason)
        ? t('residence.settings.blocked')
        : reason === 'declare'
          ? t('residence.settings.needed')
          : t('residence.settings.confirmed');
  const name = data?.country ? (countryByCode(data.country)?.name ?? data.country) : data ? t('residence.settings.notSet') : '…';
  return (
    <Line k={t('residence.country')} sub={sub}>
      <span className="set-val">{name}</span>
      <button className="btn ghost sm" onClick={() => openResidence()}>{t('residence.update')}</button>
    </Line>
  );
}
