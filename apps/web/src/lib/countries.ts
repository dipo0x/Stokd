/**
 * Every country, for the country-of-residence picker. The same list as the app (apps/mobile/src/lib/countries.ts).
 */
export type Country = { code: string; name: string };

// ISO 3166-1 alpha-2, English short names.
const RAW =
  'AF:Afghanistan|AX:Åland Islands|AL:Albania|DZ:Algeria|AS:American Samoa|AD:Andorra|AO:Angola|AI:Anguilla|' +
  'AQ:Antarctica|AG:Antigua and Barbuda|AR:Argentina|AM:Armenia|AW:Aruba|AU:Australia|AT:Austria|AZ:Azerbaijan|' +
  'BS:Bahamas|BH:Bahrain|BD:Bangladesh|BB:Barbados|BY:Belarus|BE:Belgium|BZ:Belize|BJ:Benin|BM:Bermuda|BT:Bhutan|' +
  'BO:Bolivia|BQ:Caribbean Netherlands|BA:Bosnia and Herzegovina|BW:Botswana|BV:Bouvet Island|BR:Brazil|' +
  'IO:British Indian Ocean Territory|BN:Brunei|BG:Bulgaria|BF:Burkina Faso|BI:Burundi|CV:Cape Verde|KH:Cambodia|' +
  'CM:Cameroon|CA:Canada|KY:Cayman Islands|CF:Central African Republic|TD:Chad|CL:Chile|CN:China|' +
  'CX:Christmas Island|CC:Cocos (Keeling) Islands|CO:Colombia|KM:Comoros|CG:Congo|CD:Congo (DRC)|CK:Cook Islands|' +
  'CR:Costa Rica|CI:Côte d’Ivoire|HR:Croatia|CU:Cuba|CW:Curaçao|CY:Cyprus|CZ:Czechia|DK:Denmark|DJ:Djibouti|' +
  'DM:Dominica|DO:Dominican Republic|EC:Ecuador|EG:Egypt|SV:El Salvador|GQ:Equatorial Guinea|ER:Eritrea|' +
  'EE:Estonia|SZ:Eswatini|ET:Ethiopia|FK:Falkland Islands|FO:Faroe Islands|FJ:Fiji|FI:Finland|FR:France|' +
  'GF:French Guiana|PF:French Polynesia|TF:French Southern Territories|GA:Gabon|GM:Gambia|GE:Georgia|DE:Germany|' +
  'GH:Ghana|GI:Gibraltar|GR:Greece|GL:Greenland|GD:Grenada|GP:Guadeloupe|GU:Guam|GT:Guatemala|GG:Guernsey|' +
  'GN:Guinea|GW:Guinea-Bissau|GY:Guyana|HT:Haiti|HM:Heard and McDonald Islands|VA:Vatican City|HN:Honduras|' +
  'HK:Hong Kong|HU:Hungary|IS:Iceland|IN:India|ID:Indonesia|IR:Iran|IQ:Iraq|IE:Ireland|IM:Isle of Man|IL:Israel|' +
  'IT:Italy|JM:Jamaica|JP:Japan|JE:Jersey|JO:Jordan|KZ:Kazakhstan|KE:Kenya|KI:Kiribati|KP:North Korea|' +
  'KR:South Korea|KW:Kuwait|KG:Kyrgyzstan|LA:Laos|LV:Latvia|LB:Lebanon|LS:Lesotho|LR:Liberia|LY:Libya|' +
  'LI:Liechtenstein|LT:Lithuania|LU:Luxembourg|MO:Macao|MG:Madagascar|MW:Malawi|MY:Malaysia|MV:Maldives|ML:Mali|' +
  'MT:Malta|MH:Marshall Islands|MQ:Martinique|MR:Mauritania|MU:Mauritius|YT:Mayotte|MX:Mexico|FM:Micronesia|' +
  'MD:Moldova|MC:Monaco|MN:Mongolia|ME:Montenegro|MS:Montserrat|MA:Morocco|MZ:Mozambique|MM:Myanmar|NA:Namibia|' +
  'NR:Nauru|NP:Nepal|NL:Netherlands|NC:New Caledonia|NZ:New Zealand|NI:Nicaragua|NE:Niger|NG:Nigeria|NU:Niue|' +
  'NF:Norfolk Island|MK:North Macedonia|MP:Northern Mariana Islands|NO:Norway|OM:Oman|PK:Pakistan|PW:Palau|' +
  'PS:Palestine|PA:Panama|PG:Papua New Guinea|PY:Paraguay|PE:Peru|PH:Philippines|PN:Pitcairn Islands|PL:Poland|' +
  'PT:Portugal|PR:Puerto Rico|QA:Qatar|RE:Réunion|RO:Romania|RU:Russia|RW:Rwanda|BL:Saint Barthélemy|' +
  'SH:Saint Helena|KN:Saint Kitts and Nevis|LC:Saint Lucia|MF:Saint Martin|PM:Saint Pierre and Miquelon|' +
  'VC:Saint Vincent and the Grenadines|WS:Samoa|SM:San Marino|ST:São Tomé and Príncipe|SA:Saudi Arabia|SN:Senegal|' +
  'RS:Serbia|SC:Seychelles|SL:Sierra Leone|SG:Singapore|SX:Sint Maarten|SK:Slovakia|SI:Slovenia|' +
  'SB:Solomon Islands|SO:Somalia|ZA:South Africa|GS:South Georgia and the South Sandwich Islands|SS:South Sudan|' +
  'ES:Spain|LK:Sri Lanka|SD:Sudan|SR:Suriname|SJ:Svalbard and Jan Mayen|SE:Sweden|CH:Switzerland|SY:Syria|' +
  'TW:Taiwan|TJ:Tajikistan|TZ:Tanzania|TH:Thailand|TL:Timor-Leste|TG:Togo|TK:Tokelau|TO:Tonga|' +
  'TT:Trinidad and Tobago|TN:Tunisia|TR:Türkiye|TM:Turkmenistan|TC:Turks and Caicos Islands|TV:Tuvalu|UG:Uganda|' +
  'UA:Ukraine|AE:United Arab Emirates|GB:United Kingdom|US:United States|UM:U.S. Outlying Islands|UY:Uruguay|' +
  'UZ:Uzbekistan|VU:Vanuatu|VE:Venezuela|VN:Vietnam|VG:British Virgin Islands|VI:U.S. Virgin Islands|' +
  'WF:Wallis and Futuna|EH:Western Sahara|YE:Yemen|ZM:Zambia|ZW:Zimbabwe';

export const countries: Country[] = RAW.split('|')
  .map((entry) => {
    const [code, name] = entry.split(':') as [string, string];
    return { code, name };
  })
  .sort((a, b) => a.name.localeCompare(b.name));

const byCode = new Map(countries.map((c) => [c.code, c]));

export const countryByCode = (code: string | null | undefined) => (code ? byCode.get(code.toUpperCase()) : undefined);

/**
 * Tokenized stocks are Reg S: no US persons, and none of the issuers serve sanctioned countries. Mirrors
 * residenceBlocked in backend/src/geo/eligibility.ts, which is what actually enforces it.
 */
const RESTRICTED = new Set(['US', 'PR', 'GU', 'VI', 'AS', 'MP', 'UM', 'CU', 'IR', 'KP', 'SY', 'RU', 'BY', 'MM', 'VE']);

export const isRestricted = (code: string) => RESTRICTED.has(code.toUpperCase());

/**
 * The country of the visitor's connection (from the site's own /api/country). Better than the browser language,
 * which travellers and expats often have set to somewhere else. Undefined on any failure or after 8s.
 */
export async function detectCountry(): Promise<Country | undefined> {
  const kept = cachedCountry();
  if (kept) return kept;
  try {
    const res = await fetch('/api/country', { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return undefined;
    const body = (await res.json()) as { country?: string | null };
    const found = body.country ? countryByCode(body.country) : undefined;
    if (found) {
      try {
        localStorage.setItem(COUNTRY_KEY, JSON.stringify({ code: found.code, at: Date.now() }));
      } catch {}
    }
    return found;
  } catch {
    return undefined;
  }
}

/** The last answer from detectCountry is kept in this browser for a day, so the picker opens on it at once. */
const COUNTRY_KEY = 'stokd:country';
const COUNTRY_FOR_MS = 24 * 60 * 60 * 1000;

/** The country detectCountry found in this browser in the last day, read synchronously (undefined if none). */
export function cachedCountry(): Country | undefined {
  try {
    const kept = JSON.parse(localStorage.getItem(COUNTRY_KEY) ?? 'null') as { code?: string; at?: number } | null;
    return kept?.code && kept.at && Date.now() - kept.at < COUNTRY_FOR_MS ? countryByCode(kept.code) : undefined;
  } catch {
    return undefined;
  }
}

/** The browser's region (from its language tag, like en-GB), as a first guess the person can change. */
export function browserCountry(): Country | undefined {
  if (typeof navigator === 'undefined') return undefined;
  for (const tag of navigator.languages ?? [navigator.language]) {
    const region = tag.split('-')[1];
    const found = region && region.length === 2 ? countryByCode(region) : undefined;
    if (found) return found;
  }
  return undefined;
}
