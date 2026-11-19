import AsyncStorage from '@react-native-async-storage/async-storage';
import { getLocales } from 'expo-localization';
import { useCallback, useSyncExternalStore } from 'react';
import { I18nManager } from 'react-native';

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

/** Languages offered in Settings, each named in its own language. The same list as the web dashboard. */
export const LOCALES = [
  { code: 'en', label: 'English', english: 'English' },
  { code: 'zh-CN', label: '简体中文', english: 'Chinese (Simplified)' },
  { code: 'zh-TW', label: '繁體中文', english: 'Chinese (Traditional)' },
  { code: 'fr', label: 'Français', english: 'French' },
  { code: 'id', label: 'Bahasa Indonesia', english: 'Indonesian' },
  { code: 'vi', label: 'Tiếng Việt', english: 'Vietnamese' },
  { code: 'uk', label: 'Українська', english: 'Ukrainian' },
  { code: 'de', label: 'Deutsch', english: 'German' },
  { code: 'pt-BR', label: 'Português (Brasil)', english: 'Portuguese (Brazil)' },
  { code: 'es', label: 'Español', english: 'Spanish' },
  { code: 'it', label: 'Italiano', english: 'Italian' },
  { code: 'pl', label: 'Polski', english: 'Polish' },
  { code: 'tr', label: 'Türkçe', english: 'Turkish' },
  { code: 'ru', label: 'Русский', english: 'Russian' },
  { code: 'ja', label: '日本語', english: 'Japanese' },
  { code: 'ko', label: '한국어', english: 'Korean' },
  { code: 'th', label: 'ไทย', english: 'Thai' },
  { code: 'hi', label: 'हिन्दी', english: 'Hindi' },
  { code: 'ar', label: 'العربية', english: 'Arabic' },
] as const;

export type Locale = (typeof LOCALES)[number]['code'];

/** Languages written right to left. React Native flips the layout for these on the next launch. */
export const RTL = new Set<Locale>(['ar']);

const DICTS: Record<Locale, Dict> = { en, 'zh-CN': zh_CN, 'zh-TW': zh_TW, fr, id, vi, uk, de, 'pt-BR': pt_BR, es, it, pl, tr, ru, ja, ko, th, hi, ar };

export type Vars = Record<string, string | number>;
/** Puts `vars` into `{name}` placeholders; unknown ones are left as written. */
export const fill = (text: string, vars?: Vars) => (vars ? text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : text);

const KEY = 'stokd.lang';

/** The phone's own language if we have it, else English. */
function fromPhone(): Locale {
  for (const l of getLocales()) {
    const tag = l.languageTag ?? '';
    const exact = LOCALES.find((x) => x.code.toLowerCase() === tag.toLowerCase());
    if (exact) return exact.code;
    if (l.languageCode === 'zh') return /hant|tw|hk|mo/i.test(tag) || /TW|HK|MO/.test(l.regionCode ?? '') ? 'zh-TW' : 'zh-CN';
    if (l.languageCode === 'pt') return 'pt-BR';
    const base = LOCALES.find((x) => x.code === l.languageCode);
    if (base) return base.code;
  }
  return 'en';
}

let locale: Locale = fromPhone();
/** Whether the person picked a language themselves, rather than following the phone. */
let chosen = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function applyDirection(next: Locale) {
  const rtl = RTL.has(next);
  if (I18nManager.isRTL !== rtl) {
    I18nManager.allowRTL(rtl);
    I18nManager.forceRTL(rtl);
  }
}

/** Resolves once the saved choice is read, so the first frame is already in the right language. */
export const i18nReady: Promise<void> = AsyncStorage.getItem(KEY)
  .then((saved) => {
    if (saved && LOCALES.some((l) => l.code === saved)) {
      locale = saved as Locale;
      chosen = true;
    }
  })
  .catch(() => {})
  .finally(() => {
    applyDirection(locale);
    emit();
  });

export function setLocale(next: Locale) {
  locale = next;
  chosen = true;
  AsyncStorage.setItem(KEY, next).catch(() => {});
  applyDirection(next);
  emit();
}

export const getLocale = () => locale;
export const isChosen = () => chosen;
/** True when the layout direction on screen doesn't match the language yet, which only a relaunch fixes. */
export const needsRelaunch = () => I18nManager.isRTL !== RTL.has(locale);

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

/** Translate outside React (alerts, push text). Components should use `useT()` so they redraw on a switch. */
export function t(key: Key, vars?: Vars): string {
  return fill(DICTS[locale][key] ?? en[key] ?? key, vars);
}

export function useLocale(): Locale {
  return useSyncExternalStore(subscribe, getLocale, getLocale);
}

/** The translate function for the current language. Redraws the component when the language changes. */
export function useT() {
  const current = useLocale();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useCallback((key: Key, vars?: Vars) => t(key, vars), [current]);
}

/** Number and date formatting tag for Intl, e.g. 'pt-BR'. */
export const intlTag = () => locale;
