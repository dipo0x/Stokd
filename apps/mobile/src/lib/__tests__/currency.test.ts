import AsyncStorage from '@react-native-async-storage/async-storage';

type CurrencyModule = typeof import('../currency');

/** A fresh module that has read `code` and `rates` from the phone, with Coinbase unreachable. */
async function loadWith(code: string | null, rates: Record<string, number> | null): Promise<CurrencyModule> {
  await AsyncStorage.clear();
  if (code) await AsyncStorage.setItem('stokd.currency', code);
  // Fresh rates, so nothing is fetched.
  if (rates) await AsyncStorage.setItem('stokd.currency.rates', JSON.stringify({ rates, at: Date.now() }));
  let mod: CurrencyModule | undefined;
  jest.isolateModules(() => {
    mod = require('../currency') as CurrencyModule;
  });
  await mod!.loadCurrency();
  return mod!;
}

beforeEach(() => {
  global.fetch = jest.fn().mockRejectedValue(new Error('offline')) as unknown as typeof fetch;
});

describe('localMoney', () => {
  it('shows naira with the naira sign', async () => {
    const { localMoney } = await loadWith('NGN', { USD: 1, NGN: 1550, EUR: 0.9 });
    expect(localMoney(10)).toBe('₦15,500.00');
    expect(localMoney(0)).toBe('₦0.00');
  });

  it('falls back to dollars when the chosen currency has no rate', async () => {
    const { localMoney } = await loadWith('GHS', { USD: 1, NGN: 1550 });
    expect(localMoney(12.5)).toBe('$12.50');
  });

  it('is dollars before anything is chosen', async () => {
    const { localMoney } = await loadWith(null, null);
    expect(localMoney(1234.5)).toBe('$1,234.50');
  });

  it('ignores a saved code it does not offer', async () => {
    const { localMoney } = await loadWith('XYZ', { USD: 1, XYZ: 2 });
    expect(localMoney(1)).toBe('$1.00');
  });

  it('does not show float drift', async () => {
    const { localMoney, localMoneyUnits } = await loadWith(null, null);
    expect(localMoney(0.1 + 0.2)).toBe('$0.30');
    expect(localMoney(1.1 * 3)).toBe('$3.30');
    expect(localMoneyUnits('123456789')).toBe('$123.46');
    expect(localMoneyUnits(1_000_000n)).toBe('$1.00');
    expect(localMoneyUnits(null)).toBe('$0.00');
  });

  it('converts USDC base units at the chosen rate', async () => {
    const { localMoneyUnits } = await loadWith('EUR', { USD: 1, EUR: 0.9 });
    expect(localMoneyUnits('10000000')).toBe('€9.00');
  });

  it('switches currency at once', async () => {
    const mod = await loadWith(null, { USD: 1, NGN: 1500 });
    mod.setCurrency('NGN');
    expect(mod.localMoney(2)).toBe('₦3,000.00');
    mod.setCurrency('NOPE');
    expect(mod.localMoney(2)).toBe('₦3,000.00');
  });
});
