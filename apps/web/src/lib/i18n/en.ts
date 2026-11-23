import { app } from './en-app';
import { help } from './en-help';
import { pages } from './en-pages';
import { prices } from './en-prices';
import { residence } from './en-residence';
import { shell } from './en-shell';
import { stock } from './en-stock';

/**
 * Every English string in the dashboard, by key. English is the source; each file in ./locales gives the
 * same keys in another language, and any key it leaves out falls back to English.
 * Values may hold placeholders like {n} or {symbol}, filled by t(key, { n: 3, symbol: 'NVDA' }).
 */
export const en = { ...shell, ...app, ...stock, ...help, ...pages, ...residence, ...prices };
export type Key = keyof typeof en;
export type Dict = Partial<Record<Key, string>>;
