/**
 * A short, human name for what a request came from ("Chrome on Mac", "iPhone app"), for the account activity
 * log, the list of signed-in devices and the sign-in alert. Read from X-Stokd-Client and the User-Agent, which the
 * caller writes: it is a label to help a person recognise their own devices, never something to trust.
 */
import type { FastifyRequest } from 'fastify';

import { clientOf } from '../auth/csrf.js';
import { ipCountry } from '../geo/eligibility.js';

const MAX = 80;

function browser(ua: string): string | null {
  if (/Edg(A|iOS)?\//.test(ua)) return 'Edge';
  if (/OPR\/|Opera/.test(ua)) return 'Opera';
  if (/SamsungBrowser\//.test(ua)) return 'Samsung Internet';
  if (/Firefox\/|FxiOS\//.test(ua)) return 'Firefox';
  if (/Chrome\/|CriOS\//.test(ua)) return 'Chrome';
  if (/Safari\//.test(ua) && /Version\//.test(ua)) return 'Safari';
  return null;
}

function system(ua: string): string | null {
  if (/iPad/.test(ua)) return 'iPad';
  if (/iPhone|iPod/.test(ua)) return 'iPhone';
  if (/Android/.test(ua)) return 'Android';
  if (/CrOS/.test(ua)) return 'ChromeOS';
  if (/Mac OS X|Macintosh/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Windows';
  if (/Linux/.test(ua)) return 'Linux';
  return null;
}

/** The label for a request: from the client it says it is and its User-Agent. */
export function deviceLabel(client: 'web' | 'mobile' | 'legacy', userAgent: string | undefined): string {
  const ua = (userAgent ?? '').slice(0, 512);
  let label: string;
  if (client === 'web') {
    const b = browser(ua);
    const s = system(ua);
    label = b && s ? `${b} on ${s}` : b ?? (s ? `Browser on ${s}` : 'Web browser');
  } else {
    // React Native's fetch: CFNetwork / Darwin on iOS, okhttp on Android.
    const os = /iPad/.test(ua) ? 'iPad' : /iPhone|CFNetwork|Darwin/.test(ua) ? 'iPhone' : /okhttp|Android/.test(ua) ? 'Android' : null;
    label = os ? `${os} app` : 'Stokd app';
    if (client === 'legacy') label += ' (older version)';
  }
  return label.slice(0, MAX);
}

export type RequestMeta = { device: string; country: string | null };

/** The device label and connection country of this request. */
export function requestMeta(req: FastifyRequest): RequestMeta {
  const ua = req.headers['user-agent'];
  const country = ipCountry(req);
  return {
    device: deviceLabel(clientOf(req), typeof ua === 'string' ? ua : undefined),
    country: country && /^[A-Z]{2}$/.test(country) ? country : null,
  };
}

const regions = new Intl.DisplayNames(['en'], { type: 'region' });

/** "Nigeria" for NG; null for no country. */
export function countryName(code: string | null): string | null {
  if (!code) return null;
  try {
    return regions.of(code) ?? code;
  } catch {
    return code;
  }
}
