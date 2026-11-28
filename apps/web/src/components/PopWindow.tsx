'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** A window over the page: a dimmed, blurred backdrop; Esc, the × or a click outside closes it. */
export function PopWindow({ title, sub, closeLabel, onClose, children }: { title: string; sub?: string; closeLabel: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', esc);
    // The page underneath shouldn't scroll while the window is open.
    const was = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', esc);
      document.body.style.overflow = was;
    };
  }, [onClose]);
  // Rendered into <body>, so no card, sticky column or transformed parent can trap or clip the window.
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => setHost(document.body), []);
  if (!host) return null;
  return createPortal(
    <div className="pop-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="pop-win" role="dialog" aria-modal="true" aria-labelledby="pop-title">
        <div className="pop-head">
          <h2 id="pop-title">{title}</h2>
          <button type="button" className="pop-x" onClick={onClose} aria-label={closeLabel}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
        {sub && <p className="pop-sub">{sub}</p>}
        {children}
      </div>
    </div>,
    host,
  );
}
