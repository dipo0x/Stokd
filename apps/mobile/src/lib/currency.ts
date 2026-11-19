import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

/** Currencies a balance can be shown in. Money itself always stays USDC; this only changes how totals read. */
export type Currency = { code: string; name: string; /** Country whose flag stands for it. */ country: string };

export const CURRENCIES: readonly Currency[] = [
  { code: 'USD', name: 'US dollar', country: 'US' },
  { code: 'EUR', name: 'Euro', country: 'EU' },
  { code: 'GBP', name: 'British pound', country: 'GB' },
  { code: 'NGN', name: 'Nigerian naira', country: 'NG' },
  { code: 'GHS', name: 'Ghanaian cedi', country: 'GH' },
  { code: 'KES', name: 'Kenyan shilling', country: 'KE' },
  { code: 'ZAR', name: 'South African rand', country: 'ZA' },
  { code: 'EGP', name: 'Egyptian pound', country: 'EG' },
  { code: 'MAD', name: 'Moroccan dirham', country: 'MA' },
  { code: 'TZS', name: 'Tanzanian shilling', country: 'TZ' },
  { code: 'CAD', name: 'Canadian dollar', country: 'CA' },
  { code: 'AUD', name: 'Australian dollar', country: 'AU' },
  { code: 'NZD', name: 'New Zealand dollar', country: 'NZ' },
  { code: 'CHF', name: 'Swiss franc', country: 'CH' },
  { code: 'SEK', name: 'Swedish krona', country: 'SE' },
  { code: 'NOK', name: 'Norwegian krone', country: 'NO' },
  { code: 'DKK', name: 'Danish krone', country: 'DK' },
  { code: 'PLN', name: 'Polish zloty', country: 'PL' },
  { code: 'CZK', name: 'Czech koruna', country: 'CZ' },
  { code: 'TRY', name: 'Turkish lira', country: 'TR' },
  { code: 'UAH', name: 'Ukrainian hryvnia', country: 'UA' },
  { code: 'AED', name: 'UAE dirham', country: 'AE' },
  { code: 'SAR', name: 'Saudi riyal', country: 'SA' },
  { code: 'QAR', name: 'Qatari riyal', country: 'QA' },
  { code: 'ILS', name: 'Israeli shekel', country: 'IL' },
  { code: 'INR', name: 'Indian rupee', country: 'IN' },
  { code: 'PKR', name: 'Pakistani rupee', country: 'PK' },
  { code: 'BDT', name: 'Bangladeshi taka', country: 'BD' },
  { code: 'IDR', name: 'Indonesian rupiah', country: 'ID' },
  { code: 'MYR', name: 'Malaysian ringgit', country: 'MY' },
  { code: 'SGD', name: 'Singapore dollar', country: 'SG' },
  { code: 'HKD', name: 'Hong Kong dollar', country: 'HK' },
  { code: 'CNY', name: 'Chinese yuan', country: 'CN' },
  { code: 'THB', name: 'Thai baht', country: 'TH' },
  { code: 'PHP', name: 'Philippine peso', country: 'PH' },
  { code: 'MXN', name: 'Mexican peso', country: 'MX' },
  { code: 'BRL', name: 'Brazilian real', country: 'BR' },
  { code: 'ARS', name: 'Argentine peso', country: 'AR' },
  { code: 'COP', name: 'Colombian peso', country: 'CO' },
  { code: 'PEN', name: 'Peruvian sol', country: 'PE' },
];

const KEY = 'stokd.currency';
const RATES_KEY = 'stokd.currency.rates';
const RATES_TTL = 6 * 3600_000;

type State = { code: string; rates: Record<string, number>; at: number };
let state: State = { code: 'USD', rates: { USD: 1 }, at: 0 };
const listeners = new Set<() => void>();
const emit = () => {
  state = { ...state };
  listeners.forEach((l) => l());
};

/** Live rates against the dollar from Coinbase's public exchange-rate feed (no key). */
async function refreshRates() {
  if (Date.now() - state.at < RATES_TTL && Object.keys(state.rates).length > 1) return;
  try {
    const res = await fetch('https://api.coinbase.com/v2/exchange-rates?currency=USD');
    const json = (await res.json()) as { data?: { rates?: Record<string, string> } };
    const raw = json.data?.rates;
    if (!raw) return;
    const rates: Record<string, number> = { USD: 1 };
    for (const c of CURRENCIES) if (raw[c.code]) rates[c.code] = Number(raw[c.code]);
    state = { ...state, rates, at: Date.now() };
    AsyncStorage.setItem(RATES_KEY, JSON.stringify({ rates, at: state.at })).catch(() => {});
    emit();
  } catch {
    // Offline: keep the last rates, or dollars.
  }
}

let started = false;
export async function loadCurrency() {
  if (started) return;
  started = true;
  try {
    const [code, rates] = await Promise.all([AsyncStorage.getItem(KEY), AsyncStorage.getItem(RATES_KEY)]);
    if (rates) {
      const parsed = JSON.parse(rates) as { rates: Record<string, number>; at: number };
      state = { ...state, rates: parsed.rates, at: parsed.at };
    }
    if (code && CURRENCIES.some((c) => c.code === code)) state = { ...state, code };
    emit();
  } catch {
    // Defaults stand.
  }
  void refreshRates();
}

export function setCurrency(code: string) {
  if (!CURRENCIES.some((c) => c.code === code)) return;
  state = { ...state, code };
  AsyncStorage.setItem(KEY, code).catch(() => {});
  emit();
  void refreshRates();
}

/** Subscribes the caller to currency changes and returns the active currency. */
export function useCurrency() {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      void loadCurrency();
      return () => listeners.delete(cb);
    },
    () => state,
  ).code;
}

/** A dollar amount in the person's chosen currency, e.g. "₦1,550,000.00". Falls back to dollars without a rate. */
export function localMoney(usd: number) {
  const rate = state.rates[state.code];
  const code = rate ? state.code : 'USD';
  const value = usd * (rate ?? 1);
  let text: string;
  try {
    text = value.toLocaleString('en-US', { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol' });
  } catch {
    text = value.toLocaleString('en-US', { style: 'currency', currency: code });
  }
  // Some engines print the code ("NGN 27,007.40") when they lack a symbol; swap in the sign people know.
  const sign = SIGNS[code];
  return sign && text.includes(code) ? text.replace(new RegExp(`${code}\\s?`), sign) : text;
}

/** Signs for currencies whose symbol en-US formatting may not know. */
const SIGNS: Record<string, string> = {
  USD: '$', EUR: '€', GBP: '£', NGN: '₦', GHS: '₵', KES: 'KSh ', ZAR: 'R ', EGP: 'E£', MAD: 'MAD ', TZS: 'TSh ',
  CAD: 'CA$', AUD: 'A$', NZD: 'NZ$', CHF: 'CHF ', SEK: 'kr ', NOK: 'kr ', DKK: 'kr ', PLN: 'zł ', CZK: 'Kč ',
  TRY: '₺', UAH: '₴', AED: 'AED ', SAR: 'SAR ', QAR: 'QAR ', ILS: '₪', INR: '₹', PKR: 'Rs ', BDT: '৳', IDR: 'Rp ',
  MYR: 'RM ', SGD: 'S$', HKD: 'HK$', CNY: '¥', THB: '฿', PHP: '₱', MXN: 'MX$', BRL: 'R$', ARS: 'AR$', COP: 'COL$', PEN: 'S/ ',
};

/** Same, from 6-decimal USDC base units. */
export const localMoneyUnits = (units: string | bigint | null) => localMoney(Number(BigInt(units ?? '0')) / 1e6);
