'use client';

import { useMarketSession } from '@/lib/buying';
import { useI18n, type Key } from '@/lib/i18n';
import type { MarketSession } from '@/lib/api';

const LABEL: Record<MarketSession, Key> = {
  regular: 'stock.session.regular',
  pre: 'stock.session.pre',
  after: 'stock.session.after',
  overnight: 'stock.session.overnight',
  weekend: 'stock.session.weekend',
  holiday: 'stock.session.holiday',
};

/** When regular hours open, in the viewer's own time zone and language ("Monday 3:30 PM"). */
const opensLabel = (iso: string | null, locale: string) =>
  iso ? new Date(iso).toLocaleString(locale, { weekday: 'long', hour: 'numeric', minute: '2-digit' }) : null;

/** A small chip by the ticker: is the US market open, in extended hours, or shut for the night, weekend or a holiday. */
export function MarketSessionChip() {
  const { t } = useI18n();
  const m = useMarketSession();
  if (!m) return null;
  return (
    <span className={`tm-session ${m.session}`} title={t('stock.session.title')}>
      <i aria-hidden />
      {t(LABEL[m.session])}
    </span>
  );
}

/**
 * Under the price, outside regular hours: the shares behind the token aren't trading (or trade thinly), so the
 * token market is the only price there is, and it can move when regular hours open.
 */
export function MarketSessionNote() {
  const { t, locale } = useI18n();
  const m = useMarketSession();
  if (!m || m.session === 'regular') return null;
  const when = opensLabel(m.opensAt, locale);
  const extended = m.session === 'pre' || m.session === 'after';
  const text = extended
    ? t(when ? 'stock.session.noteExtended' : 'stock.session.noteExtendedNoTime', { when: when ?? '' })
    : t(when ? 'stock.session.noteClosed' : 'stock.session.noteClosedNoTime', { when: when ?? '' });
  return <p className={`tm-session-note ${extended ? 'ext' : 'shut'}`}>{text}</p>;
}
