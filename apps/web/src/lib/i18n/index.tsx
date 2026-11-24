'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

import { en, type Dict, type Key } from './en';
import { ar } from './locales/ar';
import { de } from './locales/de';
import { es } from './locales/es';
import { fr } from './locales/fr';
import { hi } from './locales/hi';
import { id } from './locales/id';
import { it } from './locales/it';
import { ja } from './locales/ja';
import { ko } from './locales/ko';
import { pl } from './locales/pl';
import { pt_BR } from './locales/pt-BR';
import { ru } from './locales/ru';
import { th } from './locales/th';
import { tr } from './locales/tr';
import { uk } from './locales/uk';
import { vi } from './locales/vi';
import { zh_CN } from './locales/zh-CN';
import { zh_TW } from './locales/zh-TW';

export type { Key } from './en';

/** Languages offered in the dashboard, each named in its own language. */
export const LOCALES = [
  { code: 'en', label: 'English' },
  { code: 'zh-CN', label: '简体中文' },
  { code: 'zh-TW', label: '繁體中文' },
  { code: 'fr', label: 'Français' },
  { code: 'id', label: 'Bahasa Indonesia' },
  { code: 'vi', label: 'Tiếng Việt' },
  { code: 'uk', label: 'Українська' },
  { code: 'de', label: 'Deutsch' },
  { code: 'pt-BR', label: 'Português (Brasil)' },
  { code: 'es', label: 'Español' },
  { code: 'it', label: 'Italiano' },
  { code: 'pl', label: 'Polski' },
  { code: 'tr', label: 'Türkçe' },
  { code: 'ru', label: 'Русский' },
  { code: 'ja', label: '日本語' },
  { code: 'ko', label: '한국어' },
  { code: 'th', label: 'ไทย' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'ar', label: 'العربية' },
] as const;

/** Languages written right to left: the page flips its direction for these. */
const RTL = new Set<string>(['ar']);
export type Locale = (typeof LOCALES)[number]['code'];

const DICTS: Record<Locale, Dict> = { en, 'zh-CN': zh_CN, 'zh-TW': zh_TW, fr, id, vi, uk, de, 'pt-BR': pt_BR, es, it, pl, tr, ru, ja, ko, th, hi, ar };

export type Vars = Record<string, string | number>;
export type T = (key: Key, vars?: Vars) => string;

const fill = (text: string, vars?: Vars) => (vars ? text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : text);

const KEY = 'stokd:lang';

/** First visit: the browser's language if we have it, else English. */
function detect(): Locale {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved && LOCALES.some((l) => l.code === saved)) return saved as Locale;
  } catch {}
  for (const lang of navigator.languages ?? [navigator.language]) {
    const exact = LOCALES.find((l) => l.code.toLowerCase() === lang.toLowerCase());
    if (exact) return exact.code;
    if (/^zh-(tw|hk|mo)|^zh-hant/i.test(lang)) return 'zh-TW';
    if (/^zh/i.test(lang)) return 'zh-CN';
    if (/^pt/i.test(lang)) return 'pt-BR';
    const base = LOCALES.find((l) => l.code === lang.split('-')[0]);
    if (base) return base.code;
  }
  return 'en';
}

/** The language on screen, for text made outside React (errors thrown from lib code). */
let current: Locale = 'en';
export const translate: T = (k, v) => fill(DICTS[current][k] ?? en[k] ?? k, v);

type Ctx = { locale: Locale; setLocale: (l: Locale) => void; t: T };
const I18n = createContext<Ctx>({ locale: 'en', setLocale: () => {}, t: (k, v) => fill(en[k] ?? k, v) });

export function I18nProvider({ children }: { children: ReactNode }) {
  // English on the server and first paint, so the markup matches; the saved or browser language follows at once.
  const [locale, setLocaleState] = useState<Locale>('en');
  useEffect(() => {
    setLocaleState(detect());
  }, []);
  useEffect(() => {
    current = locale;
    document.documentElement.lang = locale;
    document.documentElement.dir = RTL.has(locale) ? 'rtl' : 'ltr';
  }, [locale]);
  const setLocale = useCallback((l: Locale) => {
    setLocaleState(l);
    try {
      localStorage.setItem(KEY, l);
    } catch {}
  }, []);
  // A key with no text yet (mid-refactor, or a typo) shows the key itself, never a crash.
  const t = useCallback<T>((k, v) => fill(DICTS[locale][k] ?? en[k] ?? k, v), [locale]);
  return <I18n.Provider value={{ locale, setLocale, t }}>{children}</I18n.Provider>;
}

export const useI18n = () => useContext(I18n);
export const useT = () => useContext(I18n).t;
