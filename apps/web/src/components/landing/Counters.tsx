'use client';

import { useEffect, useRef, useState } from 'react';

export type Counter = { label: string; value: number };

function Num({ to, go }: { to: number; go: boolean }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!go) return;
    const start = performance.now();
    const dur = 1100;
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / dur);
      const eased = 1 - Math.pow(1 - k, 3);
      setN(Math.round(to * eased));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [go, to]);
  return <>{(go ? n : to).toLocaleString('en-US')}</>;
}

/** Real numbers from the API, counted up once they scroll into view. The cream panel between the hero and the sections. */
export function Counters({ items, source, note }: { items: Counter[]; source: string; note: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [go, setGo] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setGo(true), { threshold: 0.3 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <section ref={ref} className="lp-panel cream lp-counters">
      <div className="lp-eyebrow"><span>{source}</span></div>
      <div className="lp-counters-row">
        {items.map((c) => (
          <div key={c.label} className="lp-counter">
            <b><Num to={c.value} go={go} /></b>
            <span>{c.label}</span>
          </div>
        ))}
      </div>
      <small className="lp-note">{note}</small>
    </section>
  );
}
