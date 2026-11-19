import { NativeTabs } from 'expo-router/native-tabs';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { useT } from '@/lib/i18n';
import { preloadEverything } from '@/lib/preload';
import { colors } from '@/theme';

/**
 * The tab bar is Apple's own (UITabBar through Expo Router's native tabs), so on iOS 26 it is the real
 * Liquid Glass bar: glass over the content, a lens on the selected tab, shrinking away on scroll.
 */
export default function TabsLayout() {
  const t = useT();
  // Signed in from here on: get every other screen ready, and top it up whenever the app comes back.
  useEffect(() => {
    preloadEverything();
    const sub = AppState.addEventListener('change', (state) => state === 'active' && preloadEverything());
    return () => sub.remove();
  }, []);

  return (
    <NativeTabs tintColor={colors.fg} minimizeBehavior="onScrollDown">
      <NativeTabs.Trigger name="home">
        <NativeTabs.Trigger.Icon sf={{ default: 'house', selected: 'house.fill' }} />
        <NativeTabs.Trigger.Label hidden>{t('tabs.home')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="squads">
        <NativeTabs.Trigger.Icon sf={{ default: 'person.2', selected: 'person.2.fill' }} />
        <NativeTabs.Trigger.Label hidden>{t('tabs.squads')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="stocks">
        <NativeTabs.Trigger.Icon sf={{ default: 'chart.line.uptrend.xyaxis', selected: 'chart.line.uptrend.xyaxis' }} />
        <NativeTabs.Trigger.Label hidden>{t('tabs.stocks')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="portfolio">
        <NativeTabs.Trigger.Icon sf={{ default: 'chart.pie', selected: 'chart.pie.fill' }} />
        <NativeTabs.Trigger.Label hidden>{t('tabs.portfolio')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      {/* Search lives inside Markets now; the route stays for deep links. */}
      <NativeTabs.Trigger name="find" hidden />
    </NativeTabs>
  );
}
