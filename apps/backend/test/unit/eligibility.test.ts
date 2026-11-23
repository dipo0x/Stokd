import type { FastifyRequest } from 'fastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const users = { findFirst: vi.fn() };

vi.mock('../../src/db/client.js', async () => {
  const schema = await vi.importActual<typeof import('../../src/db/schema.js')>('../../src/db/schema.js');
  return { schema, db: { query: { users } } };
});

const { assertCanTrade, blockedIn, decide, declaredReason, eligibility, residenceBlocked, ROUTES } = await import('../../src/geo/eligibility.js');
const { residenceBody } = await import('../../src/routes/residence.js');
const { HttpError } = await import('../../src/http.js');

const WALLET = '0x' + 'ab'.repeat(20);
const DECLARED = new Date('2026-11-20T00:00:00Z');
// Real addresses from the bundled GeoLite2 data: Google DNS (US), Strato (DE), a Nigerian range (NG).
const IP = { us: '8.8.8.8', de: '85.214.132.117', ng: '41.58.0.1', local: '127.0.0.1' };

const req = (ip: string, address: string | undefined = WALLET) => ({ ip, address }) as unknown as FastifyRequest;

beforeEach(() => users.findFirst.mockReset());

describe('blockedIn', () => {
  it('blocks the US and every US territory on every route', () => {
    for (const c of ['US', 'PR', 'GU', 'VI', 'AS', 'MP', 'UM', 'us', 'pr']) {
      for (const r of ROUTES) expect(blockedIn(c, r)).toBe(true);
    }
  });

  it('blocks sanctioned countries on every route', () => {
    for (const c of ['CU', 'IR', 'KP', 'SY', 'RU', 'BY', 'MM', 'VE']) {
      for (const r of ROUTES) expect(blockedIn(c, r)).toBe(true);
    }
  });

  it('blocks Canada and Switzerland only for Ondo', () => {
    for (const c of ['CA', 'CH']) {
      expect(blockedIn(c, 'ondo')).toBe(true);
      for (const r of ROUTES.filter((x) => x !== 'ondo')) expect(blockedIn(c, r)).toBe(false);
    }
  });

  it('allows everywhere else', () => {
    for (const c of ['NG', 'GB', 'DE', 'FR', 'BR', 'IN', 'JP', 'AE', 'MX']) {
      for (const r of ROUTES) expect(blockedIn(c, r)).toBe(false);
    }
  });

  it('residenceBlocked is the every-route list (US, territories, sanctioned), not Ondo extras', () => {
    expect(residenceBlocked('US')).toBe(true);
    expect(residenceBlocked('ir')).toBe(true);
    expect(residenceBlocked('CA')).toBe(false);
    expect(residenceBlocked('NG')).toBe(false);
  });
});

describe('decide', () => {
  const ok = { country: 'NG', notUsPersonAt: DECLARED };

  it('needs a signed-in person', () => {
    expect(decide(null, null, 'base')).toBe('sign_in');
  });

  it('needs both a country and the confirmation', () => {
    expect(decide({ country: null, notUsPersonAt: DECLARED }, null, 'base')).toBe('declare');
    expect(decide({ country: 'NG', notUsPersonAt: null }, null, 'base')).toBe('declare');
    expect(decide({ country: null, notUsPersonAt: null }, null, 'base')).toBe('declare');
  });

  it('refuses a declared US residence as a US person, other blocked places as country', () => {
    expect(decide({ country: 'US', notUsPersonAt: DECLARED }, null, 'base')).toBe('us_person');
    expect(decide({ country: 'PR', notUsPersonAt: DECLARED }, null, 'squads')).toBe('us_person');
    expect(decide({ country: 'IR', notUsPersonAt: DECLARED }, null, 'base')).toBe('country');
    expect(decide({ country: 'CA', notUsPersonAt: DECLARED }, null, 'ondo')).toBe('country');
    expect(decide({ country: 'CA', notUsPersonAt: DECLARED }, null, 'base')).toBeNull();
  });

  it('refuses a connection from a blocked country, except for agents', () => {
    expect(decide(ok, 'US', 'base')).toBe('connection');
    expect(decide(ok, 'RU', 'xstocks')).toBe('connection');
    expect(decide(ok, 'CH', 'ondo')).toBe('connection');
    expect(decide(ok, 'CH', 'backpack')).toBeNull();
    expect(decide(ok, 'US', 'agents')).toBeNull();
  });

  it('lets an unknown connection through (local development, private ranges)', () => {
    for (const r of ROUTES) expect(decide(ok, null, r)).toBeNull();
  });

  it('checks the declaration before the connection', () => {
    expect(decide({ country: 'NG', notUsPersonAt: null }, 'US', 'base')).toBe('declare');
    expect(decide({ country: 'US', notUsPersonAt: DECLARED }, 'US', 'base')).toBe('us_person');
  });
});

describe('eligibility', () => {
  it('reports every route for an eligible person on an allowed connection', async () => {
    users.findFirst.mockResolvedValue({ country: 'NG', notUsPersonAt: DECLARED });
    const e = await eligibility(req(IP.ng));
    expect(e).toMatchObject({ allowed: true, reason: null, country: 'NG', ipCountry: 'NG', declared: true });
    expect(Object.values(e.routes).every(Boolean)).toBe(true);
  });

  it('blocks a US connection but keeps agents open', async () => {
    users.findFirst.mockResolvedValue({ country: 'DE', notUsPersonAt: DECLARED });
    const e = await eligibility(req(IP.us));
    expect(e).toMatchObject({ allowed: false, reason: 'connection', ipCountry: 'US' });
    expect(e.routes.agents).toBe(true);
    expect(e.routes.base).toBe(false);
  });

  it('asks for a declaration from someone without one', async () => {
    users.findFirst.mockResolvedValue({ country: 'DE', notUsPersonAt: null });
    const e = await eligibility(req(IP.de));
    expect(e).toMatchObject({ allowed: false, reason: 'declare', country: 'DE', declared: false });
  });

  it('reads the user once per check', async () => {
    users.findFirst.mockResolvedValue(null);
    await eligibility(req(IP.local, '0x' + 'AB'.repeat(20)));
    expect(users.findFirst).toHaveBeenCalledOnce();
  });
});

describe('assertCanTrade', () => {
  async function thrown(p: Promise<void>) {
    try {
      await p;
    } catch (err) {
      return err as InstanceType<typeof HttpError>;
    }
    return null;
  }

  it('passes an eligible person', async () => {
    users.findFirst.mockResolvedValue({ country: 'NG', notUsPersonAt: DECLARED });
    expect(await thrown(assertCanTrade(req(IP.ng), 'base'))).toBeNull();
  });

  it('answers 451 residence_required when the declaration is missing', async () => {
    users.findFirst.mockResolvedValue({ country: 'NG', notUsPersonAt: null });
    const err = await thrown(assertCanTrade(req(IP.ng), 'base'));
    expect(err).toBeInstanceOf(HttpError);
    expect(err).toMatchObject({ status: 451, code: 'residence_required', details: { reason: 'declare' } });
  });

  it('answers 451 region_restricted for a US connection, with the reason', async () => {
    users.findFirst.mockResolvedValue({ country: 'NG', notUsPersonAt: DECLARED });
    const err = await thrown(assertCanTrade(req(IP.us), 'squads'));
    expect(err).toMatchObject({ status: 451, code: 'region_restricted', details: { reason: 'connection' } });
  });

  it('ignores the connection for agents, never the declaration', async () => {
    users.findFirst.mockResolvedValue({ country: 'NG', notUsPersonAt: DECLARED });
    expect(await thrown(assertCanTrade(req(IP.us), 'agents'))).toBeNull();
    users.findFirst.mockResolvedValue({ country: 'US', notUsPersonAt: DECLARED });
    expect(await thrown(assertCanTrade(req(IP.ng), 'agents'))).toMatchObject({ status: 451, code: 'region_restricted' });
  });
});

describe('declaredReason (paymaster)', () => {
  it('uses only the declaration', async () => {
    users.findFirst.mockResolvedValue({ country: 'NG', notUsPersonAt: DECLARED });
    expect(await declaredReason(WALLET, 'squads')).toBeNull();
    users.findFirst.mockResolvedValue(null);
    expect(await declaredReason(WALLET, 'squads')).toBe('sign_in');
  });
});

describe('residenceBody', () => {
  it('takes a two-letter code, uppercased, and an explicit true', () => {
    expect(residenceBody.parse({ country: 'ng', notUsPerson: true })).toEqual({ country: 'NG', notUsPerson: true });
  });

  it('refuses a missing or false confirmation, bad codes and extra fields', () => {
    for (const body of [
      { country: 'NG' },
      { country: 'NG', notUsPerson: false },
      { country: 'NGA', notUsPerson: true },
      { country: 'N1', notUsPerson: true },
      { country: 'NG', notUsPerson: true, notUsPersonAt: '2020-01-01' },
    ]) {
      expect(residenceBody.safeParse(body).success).toBe(false);
    }
  });
});
