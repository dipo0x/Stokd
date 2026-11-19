import { useEffect, useState } from 'react';

import { t } from '@/lib/i18n';

/** Time until `deadline`, ticking every second: "2d 04h", "5h 12m" or "12:03" under an hour. */
export function useCountdown(deadline: string | undefined) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const ms = deadline ? new Date(deadline).getTime() - now : 0;
  if (ms <= 0) return { text: t('squads.countdown.ended'), urgent: false, ended: true };
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (d >= 1) return { text: t('squads.countdown.dh', { d, h: pad(h) }), urgent: false, ended: false };
  if (h >= 1) return { text: t('squads.countdown.hm', { h, m: pad(m) }), urgent: false, ended: false };
  return { text: `${pad(m)}:${pad(sec)}`, urgent: true, ended: false };
}
