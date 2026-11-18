import { intlTag, type Key } from '@/lib/i18n';

import type { ActivityItem } from './types';

/** `label` is a translation key; translate it where it is drawn. */
export const CATEGORIES: { id: string; label: Key; kinds: readonly ActivityItem['kind'][] | null }[] = [
  { id: 'all', label: 'activity.cat.all', kinds: null },
  { id: 'deposit', label: 'activity.cat.deposit', kinds: ['deposit'] },
  { id: 'withdrawal', label: 'activity.cat.withdrawal', kinds: ['withdrawal'] },
  { id: 'bought', label: 'activity.cat.bought', kinds: ['seat', 'filled'] },
  { id: 'sent', label: 'activity.cat.sent', kinds: ['sale'] },
  { id: 'refund', label: 'activity.cat.refund', kinds: ['refund'] },
  { id: 'boost', label: 'activity.cat.boost', kinds: ['boost'] },
];

/** `label` is a translation key; translate it where it is drawn. */
export const STATUSES: { id: string; label: Key; value: ActivityItem['status'] | null }[] = [
  { id: 'all', label: 'activity.status.all', value: null },
  { id: 'completed', label: 'activity.status.completed', value: 'completed' },
  { id: 'pending', label: 'activity.status.pending', value: 'pending' },
  { id: 'reversed', label: 'activity.status.reversed', value: 'reversed' },
];

export const monthKey = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

export const monthName = (key: string) => {
  const [y, m] = key.split('-').map(Number);
  return new Date(y!, m! - 1, 1).toLocaleDateString(intlTag(), { month: 'long', year: 'numeric' });
};

/** Dollars that came in and went out across some entries. Reversed ones are left out. */
export function flow(items: ActivityItem[]) {
  let inn = 0;
  let out = 0;
  for (const i of items) {
    if (i.value === undefined || i.status === 'reversed') continue;
    if (i.value > 0) inn += i.value;
    else out -= i.value;
  }
  return { inn, out };
}
