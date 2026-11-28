'use client';

import { useEffect, useRef, useState, type PointerEvent } from 'react';

/** True when the person asked their system for less motion. Read once on the client. */
function reducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/**
 * A number that counts up to `value` (ease-out, ~0.9s) the first time it is known, then glides to each new value
 * from where it was. `format` draws it, so money stays money the whole way. Reduced motion: shows the value at once.
 */
export function CountUp({ value, format, duration = 900 }: { value: number; format: (n: number) => string; duration?: number }) {
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    if (reducedMotion()) {
      from.current = value;
      setShown(value);
      return;
    }
    const start = performance.now();
    const a = from.current;
    let frame = 0;
    const tick = (now: number) => {
      const k = Math.min(1, (now - start) / duration);
      const n = a + (value - a) * (1 - (1 - k) ** 3);
      from.current = n;
      setShown(n);
      if (k < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, duration]);
  return <>{format(shown)}</>;
}

/** Pointer handler that tells a card where the cursor is (--mx / --my), for the soft spotlight in CSS (.glow-card). */
export function trackGlow(e: PointerEvent<HTMLElement>) {
  const el = e.currentTarget;
  const r = el.getBoundingClientRect();
  el.style.setProperty('--mx', `${e.clientX - r.left}px`);
  el.style.setProperty('--my', `${e.clientY - r.top}px`);
}
