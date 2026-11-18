import type { ActivityItem } from './types';

export const CATEGORIES: { id: string; label: string; kinds: readonly ActivityItem['kind'][] | null }[] = [
  { id: 'all', label: 'All categories', kinds: null },
  { id: 'deposit', label: 'Deposits', kinds: ['deposit'] },
  { id: 'withdrawal', label: 'Withdrawals', kinds: ['withdrawal'] },
  { id: 'bought', label: 'Stock bought', kinds: ['seat', 'filled'] },
  { id: 'sent', label: 'Stock sent out', kinds: ['sale'] },
  { id: 'refund', label: 'Refunds', kinds: ['refund'] },
  { id: 'boost', label: 'Boosts', kinds: ['boost'] },
];

export const STATUSES: { id: string; label: string; value: ActivityItem['status'] | null }[] = [
  { id: 'all', label: 'All statuses', value: null },
  { id: 'completed', label: 'Completed', value: 'completed' },
  { id: 'pending', label: 'Pending', value: 'pending' },
  { id: 'reversed', label: 'Reversed', value: 'reversed' },
];

export const monthKey = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

export const monthName = (key: string) => {
  const [y, m] = key.split('-').map(Number);
  return new Date(y!, m! - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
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
