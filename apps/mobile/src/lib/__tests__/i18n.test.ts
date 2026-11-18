import { I18nManager } from 'react-native';

type I18n = typeof import('../i18n');
type PhoneLocale = { languageTag?: string; languageCode?: string | null; regionCode?: string | null };

/** A fresh copy of the module, as if the app started on a phone set to `locales`. */
function loadI18n(locales: PhoneLocale[], extra?: () => void): I18n {
  let mod: I18n | undefined;
  jest.isolateModules(() => {
    jest.doMock('expo-localization', () => ({ getLocales: () => locales }));
    extra?.();
    mod = require('../i18n') as I18n;
  });
  return mod!;
}

afterEach(() => {
  jest.dontMock('expo-localization');
  jest.dontMock('../i18n/locales/de');
});

describe('fill', () => {
  const { fill } = loadI18n([{ languageTag: 'en-US', languageCode: 'en' }]);

  it('puts values into placeholders', () => {
    expect(fill('{n}h left', { n: 5 })).toBe('5h left');
    expect(fill('{a} and {b}, {a} again', { a: 'x', b: 2 })).toBe('x and 2, x again');
  });

  it('leaves unknown placeholders and text without vars alone', () => {
    expect(fill('{amount} cash', { other: 1 })).toBe('{amount} cash');
    expect(fill('{amount} cash')).toBe('{amount} cash');
  });

  it('keeps a zero', () => {
    expect(fill('{n}m left', { n: 0 })).toBe('0m left');
  });
});

describe('locale from the phone', () => {
  const cases: [PhoneLocale[], string][] = [
    [[{ languageTag: 'fr-FR', languageCode: 'fr', regionCode: 'FR' }], 'fr'],
    [[{ languageTag: 'pt-BR', languageCode: 'pt', regionCode: 'BR' }], 'pt-BR'],
    [[{ languageTag: 'pt-PT', languageCode: 'pt', regionCode: 'PT' }], 'pt-BR'],
    [[{ languageTag: 'zh-Hant-TW', languageCode: 'zh', regionCode: 'TW' }], 'zh-TW'],
    [[{ languageTag: 'zh-HK', languageCode: 'zh', regionCode: 'HK' }], 'zh-TW'],
    [[{ languageTag: 'zh-Hans-CN', languageCode: 'zh', regionCode: 'CN' }], 'zh-CN'],
    [[{ languageTag: 'ar-EG', languageCode: 'ar', regionCode: 'EG' }], 'ar'],
    // The first language the app has wins.
    [[{ languageTag: 'sw-KE', languageCode: 'sw' }, { languageTag: 'de-DE', languageCode: 'de' }], 'de'],
    // Nothing the app speaks: English.
    [[{ languageTag: 'sw-KE', languageCode: 'sw' }], 'en'],
    [[], 'en'],
  ];

  it.each(cases)('%j -> %s', (locales, expected) => {
    expect(loadI18n(locales).getLocale()).toBe(expected);
  });
});

describe('t', () => {
  it('translates and fills', () => {
    const i18n = loadI18n([{ languageTag: 'de-DE', languageCode: 'de' }]);
    expect(i18n.t('home.time.hoursLeft', { n: 3 })).toBe('noch 3 Std.');
    i18n.setLocale('en');
    expect(i18n.t('home.time.hoursLeft', { n: 3 })).toBe('3h left');
  });

  it('falls back to English for a key the language lacks', () => {
    const i18n = loadI18n([{ languageTag: 'de-DE', languageCode: 'de' }], () => {
      jest.doMock('../i18n/locales/de', () => ({ de: {} }));
    });
    expect(i18n.getLocale()).toBe('de');
    expect(i18n.t('home.time.ended')).toBe('ended');
  });

  it('a picked language is remembered as a choice', () => {
    const i18n = loadI18n([{ languageTag: 'en-US', languageCode: 'en' }]);
    expect(i18n.isChosen()).toBe(false);
    i18n.setLocale('ja');
    expect(i18n.getLocale()).toBe('ja');
    expect(i18n.isChosen()).toBe(true);
    expect(i18n.intlTag()).toBe('ja');
  });
});

describe('right to left', () => {
  it('only Arabic is written right to left', () => {
    const { RTL, LOCALES } = loadI18n([{ languageTag: 'en-US', languageCode: 'en' }]);
    expect([...RTL]).toEqual(['ar']);
    expect(LOCALES.filter((l) => RTL.has(l.code)).map((l) => l.code)).toEqual(['ar']);
  });

  it('choosing Arabic flips the layout', () => {
    const force = jest.spyOn(I18nManager, 'forceRTL').mockImplementation(() => {});
    jest.spyOn(I18nManager, 'allowRTL').mockImplementation(() => {});
    const i18n = loadI18n([{ languageTag: 'en-US', languageCode: 'en' }]);
    i18n.setLocale('ar');
    expect(force).toHaveBeenLastCalledWith(true);
    // The running layout only changes on relaunch.
    expect(i18n.needsRelaunch()).toBe(true);
    jest.restoreAllMocks();
  });
});
