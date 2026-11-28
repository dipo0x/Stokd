'use client';

import { useEffect, useState } from 'react';

import { useT, type Key } from '@/lib/i18n';

type Choice = 'system' | 'light' | 'dark';
const KEY = 'stokd:theme';

/**
 * Runs in <head> before the first paint so the page never flashes the wrong theme. A saved Light or Dark sets
 * data-theme; a saved System leaves it unset so globals.css follows prefers-color-scheme; nothing saved means Dark.
 */
export const themeScript = `(function(){var d=document.documentElement;try{var t=localStorage.getItem('${KEY}');if(t==='light'||t==='dark'){d.dataset.theme=t;return;}if(t==='system')return;}catch(e){}d.dataset.theme='dark';})();`;

/** Dark unless the person picked Light or System. */
function saved(): Choice {
  try {
    const t = localStorage.getItem(KEY);
    if (t === 'light' || t === 'dark' || t === 'system') return t;
  } catch {}
  return 'dark';
}

function apply(choice: Choice) {
  const root = document.documentElement;
  if (choice === 'system') delete root.dataset.theme;
  else root.dataset.theme = choice;
  try {
    // System is saved too: with nothing saved the site starts in Dark.
    localStorage.setItem(KEY, choice);
  } catch {}
}

const ICONS: Record<Choice, React.ReactNode> = {
  system: (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M8 20h8M12 16v4" />
    </svg>
  ),
  light: (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
    </svg>
  ),
  dark: (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z" />
    </svg>
  ),
};
const ORDER: Choice[] = ['system', 'light', 'dark'];
/** The switch reads left to right as the choice people think in: light, dark, then "match my device". */
const SWITCH: Choice[] = ['light', 'dark', 'system'];

/**
 * Light, Dark and System side by side, the current one raised, so it reads at a glance as the theme switch
 * (a single icon that opened a menu looked like any other button). System is the default and follows the device.
 */
export function ThemeToggle() {
  const t = useT();
  // Null until mounted, so the server markup (which can't know the choice) matches the first client render.
  const [choice, setChoice] = useState<Choice | null>(null);
  useEffect(() => {
    setChoice(saved());
  }, []);

  return (
    <div className="theme-switch" role="radiogroup" aria-label={t('theme.label')}>
      {SWITCH.map((c) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={c === choice}
          aria-label={t(`theme.${c}` as Key)}
          title={t(`theme.${c}` as Key)}
          className={c === choice ? 'on' : ''}
          onClick={() => {
            apply(c);
            setChoice(c);
          }}
        >
          {ICONS[c]}
        </button>
      ))}
    </div>
  );
}

export { saved as savedTheme, apply as applyTheme, ICONS as THEME_ICONS, ORDER as THEMES };
export type { Choice as ThemeChoice };
