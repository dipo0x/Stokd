import { ed25519 } from '@noble/curves/ed25519';
import { base58 } from '@scure/base';
import { describe, expect, it } from 'vitest';

import { nextOpen, ondoSession } from '../../src/equivalents/hours.js';
import { pickEquivalent, type Equivalent } from '../../src/equivalents/index.js';
import { costPct, fairValue, plainTicker, scaledMultiplier } from '../../src/equivalents/reference.js';
import { compileLegacy, isEmptySignature, parseTransaction, serializeTransaction, signerIndex } from '../../src/equivalents/solanaTx.js';

/**
 * A real unsigned order from Jupiter's Swap API V2 (GET lite-api.jup.ag/swap/v2/order, 22 Nov 2026 23:27 UTC,
 * $25 USDC to Backpack NKE, taker 9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM). Nothing was signed or sent.
 */
const JUPITER_V0 =
  'AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAQADB36MCIdgv94d3c8ywX8gm4JC7lKq8TH6zYjQ6ixtCwbySffeAgRyahCNY9Tr2rT7/yyTCOEuhmVqcmZZnRdnsip9Wh2ebPTVqpMrhUukLxzdiWUcdxY/UeYe4FCeCPwcXdPqjPWsrKjNBSB1EhdcQ871Sl3Znt4goWtVJTc485fcjJclj04kifG7PRApFI4NgwtaE5na/xCEBI572Nvp+FkDBkZv5SEXMv/srbpyw5vnvIzlu8X3EmssQ5s6QAAAAAR51VvyMcBu7nTFbs5oFQf9sbLeo/SOUQKxzaJWvBOPwPyNVtkqx5a5ICaqS+rzjsxl4+z35YrXi4O+eTKkbLcEBQAFAmmSAQAFAAkD1QgAAAAAAAAEBgABABgPFAEBBh8AAwERGBMUBhAGBxUAFgsDAQoMDRMUFxEYCQIOCAYSJ7tk+swxxK8UQHh9AQAAAABOgwsAAAAAAGQACgAAAAEAAAAoECcAAQIpv5UHKk+/BN9xdZPnOLzMIScoFcJHGoDZ+fVVsNSEJQE1BhMAKAEUFdtI0CAnWu85nrTKre5ozkrSRYvMkDbWdirUCuabXOqCBzI1KTEsJysEIjMfKg==';
const TAKER = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
const JUPITERZ_V0 =
  'AgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAIACA5dPfE19Rxr6cvl4FQ7JGPL0QTL2NtDCrzJjdFoigSsQ36MCIdgv94d3c8ywX8gm4JC7lKq8TH6zYjQ6ixtCwbyOmlbIJUvZfGCOAb1LW93kXlUj2Tpz9VPMIbtPSY68hdMlDQosdRali6RhRVyM2iVfEgBW+v58Ig3AqpCPc+vMNPqjPWsrKjNBSB1EhdcQ871Sl3Znt4goWtVJTc485fc+v6jdhWNU/kTdovq/VozZrKKCLJJsCa6cFykIO2fPl4AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABEteK80GZScZ28KpDDsh9ZpgdMYY+/9YXnZL+HEelKAwZGb+UhFzL/7K26csOb57yM5bvF9xJrLEObOkAAAAAG3fbh12Whk9nL4UbO63msHLSF7V9bN5E6jPWFfv8AqQbd9uHudY/eGEJdvORszdq2GvxNg7kNJ/69+SjYoYv8SlhJ+3Kju+kf3FsOalf2PFoctFsgZ6btDKzTY5XIoQKMlyWPTiSJ8bs9ECkUjg2DC1oTmdr/EIQEjnvY2+n4Wcb6evO+2606PWXzaqvJdDGxu+TC0vbg5HymAgNFL11heqPPYVDupSjnR4GBDwHfnJcRDotjXtlwUtb2Rx+5BJcECAAJAykKAAAAAAAACAAFAkANAwAMBgECAQcGCgEBCwsBAAQDAgUNCQcKBiWoYLejXAoooEB4fQEAAAAA21g8BAAAAACPgQNrAAAAAAoAAAAAAA==';

describe('Solana transaction format', () => {
  it('reads a real Jupiter v0 transaction and writes it back byte for byte', () => {
    const bytes = Buffer.from(JUPITER_V0, 'base64');
    const tx = parseTransaction(bytes);
    expect(tx.version).toBe(0);
    expect(tx.numRequiredSignatures).toBe(1);
    expect(tx.staticKeys[0]).toBe(TAKER);
    expect(signerIndex(tx, TAKER)).toBe(0);
    expect(signerIndex(tx, 'HAgk14JpMQLgt6rVgv7cBQFJWFto5Dqxi472uT3DKpqk')).toBe(-1);
    expect(isEmptySignature(tx.signatures[0]!)).toBe(true);
    expect(Buffer.from(serializeTransaction(tx.signatures, tx.message))).toEqual(bytes);
  });

  it('assembles a legacy transaction whose fee payer signs and verifies', () => {
    const secret = ed25519.utils.randomPrivateKey();
    const payer = base58.encode(ed25519.getPublicKey(secret));
    const other = base58.encode(new Uint8Array(32).fill(7));
    const program = '99vQwtBwYtrqqD9YSXbdum3KBdxPAVxYTaQ3cfnJSrN2';
    const unsigned = compileLegacy(payer, base58.encode(new Uint8Array(32).fill(1)), [
      { programId: program, keys: [{ pubkey: other, isSigner: false, isWritable: false }, { pubkey: payer, isSigner: true, isWritable: true }], data: '0b9c60' },
    ]);
    const tx = parseTransaction(unsigned);
    expect(tx.version).toBe('legacy');
    expect(tx.staticKeys).toEqual([payer, other, program]);
    // header: 1 signer, 0 read-only signers, 2 read-only others (the account and the program)
    expect([...tx.message.slice(0, 3)]).toEqual([1, 0, 2]);
    const sig = ed25519.sign(tx.message, secret);
    const signed = parseTransaction(serializeTransaction([sig], tx.message));
    expect(ed25519.verify(signed.signatures[signerIndex(signed, payer)]!, signed.message, base58.decode(payer))).toBe(true);
  });

  it('refuses garbage', () => {
    expect(() => parseTransaction(new Uint8Array([1, 2, 3]))).toThrow();
  });

  it('finds the taker in slot 1 of a real JupiterZ order, after the market maker who pays the fee', () => {
    // GET lite-api.jup.ag/swap/v2/order, 22 Nov 2026 23:57 UTC, $25 USDC to Ondo AAPLon, router jupiterz. Not signed or sent.
    const tx = parseTransaction(Buffer.from(JUPITERZ_V0, 'base64'));
    expect(tx.numRequiredSignatures).toBe(2);
    expect(tx.staticKeys[0]).toBe('7GyhUnKw2NAjTv9NmpAT3H6VXg7cFHzKA3TFnpiXEAFC');
    expect(signerIndex(tx, TAKER)).toBe(1);
    expect(tx.staticKeys).toContain('123mYEnRLM2LLYsJW3K6oyYh8uP1fngj732iG638ondo');
  });
});

describe('Ondo trading hours', () => {
  const at = (iso: string) => ondoSession(new Date(iso));
  it('follows the 24/5 timetable in New York time', () => {
    expect(at('2026-11-22T23:25:00Z')).toBe('closed'); // Sunday 6:25pm ET
    expect(at('2026-11-23T01:06:00Z')).toBe('overnight'); // Sunday 8:06pm ET
    expect(at('2026-11-23T15:00:00Z')).toBe('core'); // Monday 10am ET
    expect(at('2026-11-23T14:30:00Z')).toBe('closed'); // Monday 9:30am ET, the pause before the open
    expect(at('2026-11-23T22:00:00Z')).toBe('post'); // Monday 5pm ET
    expect(at('2026-11-28T00:30:00Z')).toBe('closed'); // Friday 7:30pm ET after the early close
    expect(at('2026-11-26T15:00:00Z')).toBe('closed'); // Thanksgiving
    expect(at('2026-11-26T02:00:00Z')).toBe('closed'); // Wednesday 9pm ET: overnight for Thanksgiving, closed
    expect(at('2026-11-27T01:30:00Z')).toBe('overnight'); // Thanksgiving 8:30pm ET: overnight for Friday
    expect(at('2026-11-21T03:00:00Z')).toBe('closed'); // Friday 10pm ET
  });
  it('knows when it next opens', () => {
    expect(nextOpen(new Date('2026-11-22T23:25:00Z'))?.toISOString()).toBe('2026-11-23T01:05:00.000Z');
    expect(nextOpen(new Date('2026-11-23T15:00:00Z'))).toBeNull();
  });
});

describe('valuing an equivalent', () => {
  it('reads the scaled UI multiplier, switching at its effective time', () => {
    const ext = [{ extension: 'scaledUiAmountConfig', state: { multiplier: '1.0238905041551842', newMultiplier: '1.03', newMultiplierEffectiveTimestamp: 2_000 } }];
    expect(scaledMultiplier(ext, 1_000)).toBeCloseTo(1.02389, 5);
    expect(scaledMultiplier(ext, 2_000)).toBe(1.03);
    expect(scaledMultiplier([], 0)).toBe(1);
  });
  it('values tokens as shares at the reference price, else the venue price', () => {
    const share = { usdPerShare: 97, source: 'nasdaq' as const, updatedAt: '' };
    const v = fairValue({ rawOut: '250000000', decimals: 9, sharesPerToken: 1.0238905, share, venueUsdPerShare: 99 });
    expect(v?.source).toBe('nasdaq');
    expect(v?.usd).toBeCloseTo(0.25 * 1.0238905 * 97, 6);
    expect(fairValue({ rawOut: '250000000', decimals: 9, sharesPerToken: 1, share: null, venueUsdPerShare: 99 })?.source).toBe('jupiter');
    expect(fairValue({ rawOut: '1', decimals: 9, sharesPerToken: 1, share: null, venueUsdPerShare: null })).toBeNull();
    expect(costPct(25, 24.5)).toBe(2);
    expect(costPct(25, 25.1)).toBe(-0.4);
  });
  it('turns every issuer symbol into the plain ticker', () => {
    expect(['ADBEon', 'ADBEc', 'KOx', 'NKE.US', 'nke'].map(plainTicker)).toEqual(['ADBE', 'ADBE', 'KO', 'NKE', 'NKE']);
  });
});

describe('choosing the equivalent for a Coinbase stock', () => {
  const eq = (p: Partial<Equivalent>): Equivalent =>
    ({ issuer: 'ondo', mint: 'm', symbol: 'X', ticker: 'NKE', isin: null, costPct: 1, tradingOpen: true, route: 'ondo', ...p }) as Equivalent;
  const all = [
    eq({ issuer: 'ondo', mint: 'ondo', symbol: 'NKEon', isin: 'US6541061031', costPct: 0.2, tradingOpen: false }),
    eq({ issuer: 'backpack', mint: 'bp', symbol: 'NKE', isin: null, costPct: 1.1, route: 'relay' }),
    eq({ issuer: 'xstocks', mint: 'x', symbol: 'NKEx', isin: 'US6541061031', costPct: 0.9, route: 'relay' }),
  ];
  it('matches by ISIN when both sides have one, preferring what can be bought now, then the cheapest', () => {
    expect(pickEquivalent(all, { symbol: 'NKEc', isin: 'US6541061031' })?.mint).toBe('x');
  });
  it('falls back to the ticker from the issuer list when the row has no ISIN', () => {
    expect(pickEquivalent(all, { symbol: 'NKEc', isin: null })?.mint).toBe('x');
    expect(pickEquivalent(all.slice(0, 2), { symbol: 'NKEc', isin: null })?.mint).toBe('bp');
  });
  it('offers a closed Ondo token only when nothing else is there', () => {
    expect(pickEquivalent([all[0]!], { symbol: 'NKEc', isin: 'US6541061031' })?.mint).toBe('ondo');
    expect(pickEquivalent(all, { symbol: 'ADBEc', isin: 'US00724F1012' })).toBeNull();
  });
});
