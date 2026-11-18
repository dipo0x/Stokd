'use client';

import { API_URL, ApiError } from '@/lib/api';
import { useT } from '@/lib/i18n';

/**
 * What a page shows when its data can't load, instead of a placeholder that never ends. A 404 from
 * the API means this server doesn't have the feature yet (an older backend); anything else is a
 * failure worth retrying.
 */
export function LoadError({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const t = useT();
  const missing = error instanceof ApiError && error.status === 404;
  const host = API_URL.replace(/^https?:\/\//, '');
  return (
    <div className="card load-error" role="alert">
      <div className="t">{missing ? t('load.missing.title') : t('load.failed.title')}</div>
      <div className="s">{missing ? t('load.missing.body', { host }) : error instanceof Error ? error.message : t('load.failed.body')}</div>
      {onRetry && <button className="btn ghost" onClick={onRetry}>{t('load.retry')}</button>}
    </div>
  );
}
