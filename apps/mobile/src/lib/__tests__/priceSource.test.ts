import { en, type Key } from '../i18n/en';
import { chartSourceText, etClock, multiplierText, priceSourceText, priceWhen } from '../priceSource';

/** English, with {placeholders} filled, as the app's t() does. */
const t = (key: Key, vars?: Record<string, string | number>) =>
  String(en[key]).replace(/\{(\w+)\}/g, (m, k: string) => (vars && k in vars ? String(vars[k]) : m));

// Monday 23 Nov 2026, 15:59 New York (EST = UTC-5).
const OPEN_AT = '2026-11-23T20:59:00.000Z';

describe('price source label', () => {
  it('names each source with its time', () => {
    expect(priceSourceText({ source: 'chainlink', updatedAt: OPEN_AT, marketStatus: 'open' }, t)).toBe('Chainlink NAV · 15:59 ET');
    expect(priceSourceText({ source: 'pool', updatedAt: OPEN_AT }, t)).toBe('Pool price · 15:59 ET');
    expect(priceSourceText({ source: 'nasdaq', updatedAt: OPEN_AT, exchange: 'NYSE', multiplier: 1.0216, marketStatus: 'open', hasTime: true }, t)).toBe(
      'NYSE last sale × 1.02 · 15:59 ET',
    );
    expect(priceSourceText({ source: 'nasdaq', updatedAt: OPEN_AT, exchange: 'Nasdaq', multiplier: 8, marketStatus: 'open', hasTime: true }, t)).toBe(
      'Nasdaq last sale × 8 · 15:59 ET',
    );
  });

  it('says Closed when the market is shut or only a closing date is known', () => {
    expect(priceSourceText({ source: 'nasdaq', updatedAt: OPEN_AT, exchange: 'NYSE', multiplier: 1, marketStatus: 'closed', hasTime: false }, t)).toBe('NYSE last sale · Closed');
    expect(priceSourceText({ source: 'chainlink', updatedAt: OPEN_AT, marketStatus: 'closed' }, t)).toBe('Chainlink NAV · Closed');
    expect(priceWhen({ source: 'nasdaq', updatedAt: '2026-11-23T12:12:00.000Z', marketStatus: 'pre', hasTime: true }, t)).toBe('Pre-market 07:12 ET');
  });

  it('labels a never-issued stock as the share, not a token', () => {
    const p = { source: 'nasdaq' as const, updatedAt: OPEN_AT, exchange: 'Nasdaq', multiplier: 1, marketStatus: 'closed' as const, hasTime: false };
    expect(priceSourceText(p, t, { notIssued: true })).toBe('Share price · Nasdaq last sale · Closed');
    expect(priceSourceText({ ...p, basis: 'share' }, t)).toBe('Share price · Nasdaq last sale · Closed');
  });

  it('shows nothing for an older server or no price', () => {
    expect(priceSourceText(null, t)).toBeNull();
    expect(priceSourceText({ updatedAt: OPEN_AT }, t)).toBeNull();
  });

  it('labels charts by source', () => {
    expect(chartSourceText({ source: 'pool' }, t)).toBe('Trades in the token’s pool on Base · GeckoTerminal');
    expect(chartSourceText({ source: 'nasdaq', basis: 'token' }, t, 1.0005)).toBe('Underlying share × 1.00 · Nasdaq, delayed');
    expect(chartSourceText({ source: 'nasdaq', basis: 'share' }, t, 8)).toBe('Underlying share · Nasdaq, delayed');
    expect(chartSourceText({ source: 'chainlink' }, t)).toBeNull();
  });

  it('formats helpers', () => {
    expect(etClock('2026-07-01T19:59:00Z')).toBe('15:59');
    expect(etClock('nope')).toBeNull();
    expect(multiplierText(8)).toBe('8');
    expect(multiplierText(1.558821)).toBe('1.56');
  });
});
