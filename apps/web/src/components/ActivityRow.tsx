'use client';

import { Icon } from '@/components/Icon';
import type { ActivityItem } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { logoSrc } from '@/lib/logo';

const GLYPH: Record<ActivityItem['kind'], string> = {
  deposit: 'in',
  withdrawal: 'outArrow',
  seat: 'seat',
  filled: 'check',
  refund: 'refund',
  sale: 'outArrow',
  boost: 'bolt',
};

/** One line of wallet history: the stock's logo (or a glyph for money moves), what happened, and the amount. */
export function ActivityRow({ item }: { item: ActivityItem }) {
  const { locale, t } = useI18n();
  const tone = item.status === 'reversed' ? 'mute' : item.amount.startsWith('+') ? 'up' : '';
  return (
    <div className="row act-row">
      <div className={`act-ico ${item.kind}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {item.icon ? <img src={logoSrc(item.icon)} alt="" /> : <Icon name={GLYPH[item.kind]} size={17} />}
      </div>
      <div className="col">
        <div className="t">
          {item.title}
          {item.status === 'pending' && <span className="pill act-pill">{t('activity.pending')}</span>}
          {item.status === 'reversed' && <span className="pill act-pill">{t('activity.reversed')}</span>}
        </div>
        <div className="s">{item.subtitle} · {new Date(item.at).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })}</div>
      </div>
      <div className="right">
        <div className={`t num ${tone}`} style={item.status === 'reversed' ? { textDecoration: 'line-through' } : undefined}>{item.amount}</div>
        {item.amountNote && <div className="s num">{item.amountNote}</div>}
      </div>
    </div>
  );
}

/** "2026-11-18" for an ISO time, in the reader's own time zone. */
export const localDay = (iso: string | number) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
