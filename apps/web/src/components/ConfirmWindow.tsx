'use client';

import { PopWindow } from '@/components/PopWindow';
import { useT } from '@/lib/i18n';

/**
 * "Are you sure?" in the same window style as the rest of the site, for anything that can't be taken back with one
 * click. Cancel (or Esc, ×, a click outside) closes it and nothing happens; the confirm button does the thing.
 */
export function ConfirmWindow({ title, body, confirmLabel, busy, onConfirm, onClose }: { title: string; body: string; confirmLabel: string; busy?: boolean; onConfirm: () => void; onClose: () => void }) {
  const t = useT();
  return (
    <PopWindow title={title} sub={body} closeLabel={t('common.cancel')} onClose={busy ? () => {} : onClose}>
      <div className="cw-actions">
        <button type="button" className="btn ghost" onClick={onClose} disabled={busy} autoFocus>{t('common.cancel')}</button>
        <button type="button" className="btn ghost danger" onClick={onConfirm} disabled={busy}>{busy ? t('common.removing') : confirmLabel}</button>
      </div>
    </PopWindow>
  );
}
