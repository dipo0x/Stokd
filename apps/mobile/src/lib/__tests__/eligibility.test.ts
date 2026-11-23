import type { Eligibility, TradeRoute } from '../api';
import { isRestricted } from '../countries';
import { isBlocked, reasonFor } from '../eligibility';

const ALL: Record<TradeRoute, boolean> = { base: true, squads: true, xstocks: true, backpack: true, ondo: true, agents: true };
const e = (over: Partial<Eligibility>): Eligibility => ({
  allowed: true,
  reason: null,
  country: 'NG',
  ipCountry: 'NG',
  declared: true,
  routes: ALL,
  ...over,
});

describe('reasonFor', () => {
  it('says nothing while eligibility is unknown (the server decides)', () => {
    expect(reasonFor(undefined, 'base')).toBeNull();
  });

  it('lets an eligible person trade', () => {
    expect(reasonFor(e({}), 'base')).toBeNull();
    expect(reasonFor(e({}), 'squads')).toBeNull();
  });

  it('asks for the declaration when the country or the confirmation is missing', () => {
    expect(reasonFor(e({ declared: false, allowed: false, reason: 'declare', routes: { ...ALL, base: false } }), 'base')).toBe('declare');
    expect(reasonFor(e({ country: null, allowed: false, reason: 'declare' }), 'squads')).toBe('declare');
  });

  it('passes on the server reason for a blocked person', () => {
    const blocked = { ...ALL, base: false, squads: false, xstocks: false, backpack: false, ondo: false };
    expect(reasonFor(e({ allowed: false, reason: 'connection', ipCountry: 'US', routes: blocked }), 'base')).toBe('connection');
    expect(reasonFor(e({ allowed: false, reason: 'us_person', country: 'US', routes: { ...blocked, agents: false } }), 'agents')).toBe('us_person');
  });

  it('names a route closed on its own (Ondo in Canada) by where it is closed', () => {
    expect(reasonFor(e({ country: 'CA', ipCountry: 'CA', routes: { ...ALL, ondo: false } }), 'ondo')).toBe('country');
    expect(reasonFor(e({ country: 'NG', ipCountry: 'CH', routes: { ...ALL, ondo: false } }), 'ondo')).toBe('connection');
    expect(reasonFor(e({ country: 'CA', ipCountry: 'CA', routes: { ...ALL, ondo: false } }), 'base')).toBeNull();
  });
});

describe('isBlocked', () => {
  it('is true only for the reasons that close trading', () => {
    expect(isBlocked('us_person')).toBe(true);
    expect(isBlocked('country')).toBe(true);
    expect(isBlocked('connection')).toBe(true);
    expect(isBlocked('declare')).toBe(false);
    expect(isBlocked('sign_in')).toBe(false);
    expect(isBlocked(null)).toBe(false);
  });
});

describe('isRestricted (mirrors the server list)', () => {
  it('covers the US, its territories and sanctioned countries, not the rest', () => {
    for (const c of ['US', 'PR', 'GU', 'VI', 'AS', 'MP', 'UM', 'CU', 'IR', 'KP', 'SY', 'RU', 'BY', 'MM', 'VE']) expect(isRestricted(c)).toBe(true);
    for (const c of ['NG', 'GB', 'CA', 'CH', 'DE']) expect(isRestricted(c)).toBe(false);
  });
});
