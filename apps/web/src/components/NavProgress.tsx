'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useT } from '@/lib/i18n';

/** How long a page may take before we say it is slow, and when we stop showing anything. */
const SLOW_MS = 2500;
const GIVE_UP_MS = 30_000;

type Phase = 'idle' | 'loading' | 'slow' | 'offline';

/**
 * Tells people their tap on a link was heard. The moment an in-app link is clicked a thin bar starts
 * moving along the top; if the next page hasn't arrived after a couple of seconds a small note says
 * it is still loading, or that the connection is gone. Both go away as soon as the page changes.
 * Without it, a slow or dropped connection makes a click look like it did nothing.
 */
export function NavProgress() {
  const t = useT();
  const path = usePathname();
  const [phase, setPhase] = useState<Phase>('idle');
  const timers = useRef<number[]>([]);

  const clear = () => {
    timers.current.forEach(window.clearTimeout);
    timers.current = [];
  };

  // The new page arrived: reset while rendering (React's way to adjust state when a value changes), and drop the timers.
  const [seen, setSeen] = useState(path);
  if (seen !== path) {
    setSeen(path);
    setPhase('idle');
  }
  useEffect(() => clear, [path]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;

      clear();
      setPhase(navigator.onLine ? 'loading' : 'offline');
      timers.current.push(
        window.setTimeout(() => setPhase((p) => (p === 'loading' ? (navigator.onLine ? 'slow' : 'offline') : p)), SLOW_MS),
        window.setTimeout(() => setPhase('idle'), GIVE_UP_MS),
      );
    };
    const onOffline = () => setPhase((p) => (p === 'idle' ? p : 'offline'));
    const onOnline = () => setPhase((p) => (p === 'offline' ? 'loading' : p));
    document.addEventListener('click', onClick);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      document.removeEventListener('click', onClick);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      clear();
    };
  }, []);

  return (
    <>
      <div className={`nav-bar ${phase === 'idle' ? '' : 'on'} ${phase === 'offline' ? 'off' : ''}`} aria-hidden />
      <div className={`nav-note ${phase === 'slow' || phase === 'offline' ? 'on' : ''}`} role="status" aria-live="polite">
        {phase === 'offline' ? t('net.offline') : phase === 'slow' ? t('net.slow') : ''}
      </div>
    </>
  );
}
