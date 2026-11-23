import { core } from './core';
import { onboarding } from './onboarding';
import { prices } from './prices';
import { residence } from './residence';
import { settings } from './settings';
import { squads } from './squads';
import { stocks } from './stocks';

/**
 * Every English string in the app, one file per area. Keys are `area.thing`; `{name}` marks a value filled in at
 * run time. Other languages translate these keys; a missing key falls back to English.
 */
export const en = {
  ...core,
  ...onboarding,
  ...prices,
  ...residence,
  ...settings,
  ...squads,
  ...stocks,
} as const;

export type Key = keyof typeof en;
export type Dict = Partial<Record<Key, string>>;
