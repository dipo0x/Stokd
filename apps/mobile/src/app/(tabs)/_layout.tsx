import { NativeTabs } from 'expo-router/native-tabs';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { preloadEverything } from '@/lib/preload';
import { colors } from '@/theme';

/**
 * The tab bar is Apple's own (UITabBar through Expo Router's native tabs), so on iOS 26 it is the real
 * Liquid Glass bar: glass over the content, a lens on the selected tab, shrinking away on scroll.
 */
export default function TabsLayout() {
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
        <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="stocks">
        <NativeTabs.Trigger.Icon sf={{ default: 'chart.line.uptrend.xyaxis', selected: 'chart.line.uptrend.xyaxis' }} />
        <NativeTabs.Trigger.Label>Stocks</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="portfolio">
        <NativeTabs.Trigger.Icon sf={{ default: 'chart.pie', selected: 'chart.pie.fill' }} />
        <NativeTabs.Trigger.Label>Portfolio</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="ranks">
        <NativeTabs.Trigger.Icon sf={{ default: 'trophy', selected: 'trophy.fill' }} />
        <NativeTabs.Trigger.Label>Ranks</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
