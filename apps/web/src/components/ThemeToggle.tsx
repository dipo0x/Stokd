'use client';

import { useEffect, useRef, useState } from 'react';

import { useT, type Key } from '@/lib/i18n';

type Choice = 'system' | 'light' | 'dark';
const KEY = 'stokd:theme';

/**
 * Runs in <head> before the first paint so the page never flashes the wrong theme. A saved Light or Dark
 * sets data-theme; System (the default) saves nothing and globals.css follows prefers-color-scheme.
 */
export const themeScript = `(function(){try{var t=localStorage.getItem('${KEY}');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t;}catch(e){}})();`;

function saved(): Choice {
  try {
    const t = localStorage.getItem(KEY);
    if (t === 'light' || t === 'dark') return t;
  } catch {}
  return 'system';
}

function apply(choice: Choice) {
  const root = document.documentElement;
  if (choice === 'system') delete root.dataset.theme;
  else root.dataset.theme = choice;
  try {
    if (choice === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, choice);
  } catch {}
}

const ICONS: Record<Choice, React.ReactNode> = {
  system: (
    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M8 20h8M12 16v4" />
    </svg>
  ),
  light: (
    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
    </svg>
  ),
  dark: (
    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z" />
    </svg>
  ),
};
const ORDER: Choice[] = ['system', 'light', 'dark'];

/** One icon showing the current theme; it opens System, Light, Dark. System is the default and follows the device. */
export function ThemeToggle() {
  const t = useT();
  // Null until mounted, so the server markup (which can't know the choice) matches the first client render.
  const [choice, setChoice] = useState<Choice | null>(null);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setChoice(saved());
  }, []);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  return (
    <div className="menu-wrap" ref={ref}>
      <button
        type="button"
        className={`icon-btn ${open ? 'on' : ''}`}
        aria-label={t('theme.label')}
        title={t('theme.label')}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {ICONS[choice ?? 'system']}
      </button>
      {open && (
        <ul className="pop-menu" role="listbox" aria-label={t('theme.label')}>
          {ORDER.map((c) => (
            <li key={c}>
              <button
                type="button"
                role="option"
                aria-selected={c === choice}
                className={c === choice ? 'on' : ''}
                onClick={() => {
                  apply(c);
                  setChoice(c);
                  setOpen(false);
                }}
              >
                <span className="pop-label">{ICONS[c]}{t(`theme.${c}` as Key)}</span>
                {c === choice && (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M20 6L9 17l-5-5" />
                  </svg>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export { saved as savedTheme, apply as applyTheme, ICONS as THEME_ICONS, ORDER as THEMES };
export type { Choice as ThemeChoice };
