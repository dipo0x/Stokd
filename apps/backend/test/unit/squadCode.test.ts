import { describe, expect, it } from 'vitest';

import { squadCode, squadIdFromCode, squadParam } from '../../src/squadCode.js';

describe('squad link codes', () => {
  it('turns a serial number into 8 characters and back, for every number we try', () => {
    for (const id of [0n, 1n, 2n, 3n, 99n, 12345n, 2n ** 31n, 2n ** 40n - 1n]) {
      const code = squadCode(id);
      expect(code).toMatch(/^[0-9a-hjkmnp-tv-z]{8}$/);
      expect(squadIdFromCode(code)).toBe(id.toString());
    }
    for (let i = 0; i < 5000; i++) expect(squadIdFromCode(squadCode(BigInt(i)))).toBe(String(i));
  });

  it('gives different codes that do not count up, with none repeated', () => {
    const seen = new Set<string>();
    for (let i = 1; i <= 20000; i++) seen.add(squadCode(BigInt(i)));
    expect(seen.size).toBe(20000);
    expect(squadCode(1n)).not.toBe(squadCode(2n));
    expect(squadCode(1n).slice(0, 4)).not.toBe(squadCode(2n).slice(0, 4));
  });

  it('keeps its output fixed, because shared links depend on it', () => {
    expect(squadCode(1n)).toBe(squadCode('1'));
    expect(squadCode(1n)).toMatchInlineSnapshot(`"7qk43gvg"`);
  });

  it('accepts a code or an older plain number in a URL, and refuses anything else', () => {
    const code = squadCode(7n);
    expect(squadParam.parse(code)).toBe('7');
    expect(squadParam.parse(code.toUpperCase())).toBe('7');
    expect(squadParam.parse('7')).toBe('7');
    expect(squadParam.safeParse('abc').success).toBe(false);
    expect(squadParam.safeParse('ilou0000').success).toBe(false);
    expect(squadParam.safeParse('../etc').success).toBe(false);
  });
});
