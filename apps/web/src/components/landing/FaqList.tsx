'use client';

import { useId, useState } from 'react';

type Item = { q: string; a: string };

/**
 * The FAQ as a slide-open accordion. A plain <details> jumps open and shut; here the answer's row grows from
 * zero height (a CSS grid-rows transition, so any text length works) and fades in, and the + turns into a ×.
 * Each question works on its own, and a keyboard or screen reader gets a real button with aria-expanded.
 */
export function FaqList({ items }: { items: readonly Item[] }) {
  const base = useId();
  const [open, setOpen] = useState<Set<number>>(new Set());
  const toggle = (i: number) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (!next.delete(i)) next.add(i);
      return next;
    });

  return (
    <div className="o-faq">
      {items.map((f, i) => {
        const on = open.has(i);
        return (
          <div key={f.q} className={`o-faq-item ${on ? 'on' : ''}`}>
            <h3>
              <button type="button" aria-expanded={on} aria-controls={`${base}-${i}`} id={`${base}-q${i}`} onClick={() => toggle(i)}>
                <span>{f.q}</span>
                <i aria-hidden />
              </button>
            </h3>
            <div className="o-faq-a" id={`${base}-${i}`} role="region" aria-labelledby={`${base}-q${i}`}>
              <div>
                <p>{f.a}</p>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
