/**
 * The pieces of Settings > Security that need no database: device names from a User-Agent, the words of each
 * alert, and the anti-phishing code every email carries.
 */
import { describe, expect, it } from 'vitest';

import { alertText, whereFrom, type AlertKind } from '../../src/security/alerts.js';
import { countryName, deviceLabel } from '../../src/security/device.js';
import { securityAlert, withAntiPhishing } from '../../src/email/templates.js';

const UA = {
  chromeMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  safariIphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  edgeWindows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  firefoxLinux: 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
  chromeAndroid: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  rnIos: 'Stokd/1 CFNetwork/1498.700.2 Darwin/23.6.0',
  rnAndroid: 'okhttp/4.12.0',
};

describe('deviceLabel', () => {
  it('names browsers and systems on the website', () => {
    expect(deviceLabel('web', UA.chromeMac)).toBe('Chrome on Mac');
    expect(deviceLabel('web', UA.safariIphone)).toBe('Safari on iPhone');
    expect(deviceLabel('web', UA.edgeWindows)).toBe('Edge on Windows');
    expect(deviceLabel('web', UA.firefoxLinux)).toBe('Firefox on Linux');
    expect(deviceLabel('web', UA.chromeAndroid)).toBe('Chrome on Android');
    expect(deviceLabel('web', undefined)).toBe('Web browser');
  });

  it('names the app by its platform', () => {
    expect(deviceLabel('mobile', UA.rnIos)).toBe('iPhone app');
    expect(deviceLabel('mobile', UA.rnAndroid)).toBe('Android app');
    expect(deviceLabel('mobile', 'curl/8.0')).toBe('Stokd app');
    expect(deviceLabel('legacy', UA.rnIos)).toBe('iPhone app (older version)');
  });

  it('stays short whatever the caller sends', () => {
    expect(deviceLabel('web', 'x'.repeat(5000)).length).toBeLessThanOrEqual(80);
  });
});

describe('alert words', () => {
  const kinds: AlertKind[] = [
    'sign_in',
    'pin_changed',
    'pin_tries_reset',
    'solana_linked',
    'solana_changed',
    'agent_connected',
    'account_locked',
    'anti_phishing_set',
    'anti_phishing_removed',
    'session_stolen',
  ];

  it('has a title, a sentence and a push for every kind', () => {
    for (const k of kinds) {
      const t = alertText(k, 'Chrome on Mac in Nigeria', 'Claude');
      expect(t.title.length).toBeGreaterThan(5);
      expect(t.what.length).toBeGreaterThan(10);
      expect(t.push.length).toBeGreaterThan(5);
    }
  });

  it('says where it came from', () => {
    expect(whereFrom({ device: 'Chrome on Mac', country: 'NG' })).toBe('Chrome on Mac in Nigeria');
    expect(whereFrom({ device: 'iPhone app', country: null })).toBe('iPhone app');
    expect(alertText('sign_in', 'Chrome on Mac in Nigeria').what).toBe('Someone just signed in to your Stokd account from Chrome on Mac in Nigeria.');
    expect(alertText('pin_changed', 'iPhone app').what).toBe('The PIN that opens Stokd was changed (iPhone app).');
    expect(alertText('pin_changed', '').push).toBe('Not you? Lock your account in Settings, Security.');
    expect(countryName(null)).toBeNull();
  });

  it('names the new Solana address and the AI app', () => {
    expect(alertText('solana_changed', '', 'So1ana111').what).toContain('So1ana111');
    expect(alertText('agent_connected', '', 'Claude').title).toBe('Claude was connected to Stokd');
  });
});

describe('the anti-phishing code in email', () => {
  const mail = securityAlert({ handle: 'ada' }, { title: 'New sign-in', what: 'Signed in.', device: 'iPhone app', place: 'Nigeria', when: new Date('2026-12-26T14:05:00Z') });

  it('goes right after <body>, and first in the text version', () => {
    const out = withAntiPhishing(mail, 'Gold2026');
    const body = out.html.indexOf('<body');
    const code = out.html.indexOf('Gold2026');
    expect(code).toBeGreaterThan(body);
    expect(code).toBeLessThan(out.html.indexOf('New sign-in', body));
    expect(out.text.startsWith('Your Stokd anti-phishing code: Gold2026\n')).toBe(true);
  });

  it('leaves the email alone when there is no code', () => {
    expect(withAntiPhishing(mail, null)).toEqual(mail);
  });

  it('works on email without the shared layout, and escapes the code', () => {
    const bare = { subject: 's', html: '<p>hi</p>', text: 'hi' };
    expect(withAntiPhishing(bare, 'a<b>').html.startsWith('<div')).toBe(true);
    expect(withAntiPhishing(bare, 'a<b>').html).toContain('a&lt;b&gt;');
  });

  it('the alert says what to do if it was not you', () => {
    expect(mail.text).toContain('Lock my account');
    expect(mail.text).toContain('26 Dec 2026, 14:05 UTC');
  });
});
