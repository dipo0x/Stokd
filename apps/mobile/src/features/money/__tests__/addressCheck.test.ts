import { addressRisk, grouped } from '../addressCheck';

const REAL = '0x12ab5f3c9e8d7c6b5a4f3e2d1c0b9a8f7e6d9f3c';
// Same first and last four characters, different in between: what a poisoner mints.
const FAKE = '0x12abffffffffffffffffffffffffffffffff9f3c';
const OTHER = '0x9999aaaabbbbccccddddeeeeffff000011112222';

describe('addressRisk', () => {
  it('knows an address sent to before, whatever its case', () => {
    expect(addressRisk(REAL.toUpperCase().replace('0X', '0x'), [REAL])).toEqual({ kind: 'known' });
  });

  it('stops an address that only looks like one sent to before', () => {
    expect(addressRisk(FAKE, [OTHER, REAL])).toEqual({ kind: 'lookalike', like: REAL });
  });

  it('calls anything else new', () => {
    expect(addressRisk(OTHER, [REAL])).toEqual({ kind: 'new' });
    expect(addressRisk(REAL, [])).toEqual({ kind: 'new' });
  });

  it('catches a lookalike that matches only the first and last four', () => {
    const near = '0x12ab' + '0'.repeat(32) + '9f3c';
    expect(addressRisk(near, [REAL]).kind).toBe('lookalike');
    const differentEnd = '0x12ab' + '0'.repeat(32) + '9f3d';
    expect(addressRisk(differentEnd, [REAL]).kind).toBe('new');
  });
});

describe('grouped', () => {
  it('shows every character in groups of four', () => {
    const g = grouped('0x12Ab5f3c9e8d7c6b5a4f3e2d1c0b9a8f7e6d9f3C');
    expect(g).toBe('0x 12Ab 5f3c 9e8d 7c6b 5a4f 3e2d 1c0b 9a8f 7e6d 9f3C');
    expect(g.replace(/[\s]/g, '').length).toBe(42);
  });
});
