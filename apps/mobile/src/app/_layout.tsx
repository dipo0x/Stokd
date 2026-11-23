import {
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold,
  useFonts,
} from '@expo-google-fonts/plus-jakarta-sans';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';

import { AppLock } from '@/features/lock/AppLock';
import { ResidenceSheet } from '@/features/residence/ResidenceSheet';
import { useAppLock } from '@/lib/appLock';
import { cacheReady } from '@/lib/cache';
import { viewNetworkReady } from '@/lib/network';
import { i18nReady } from '@/lib/i18n';
import { lockPortrait } from '@/lib/orientation';
import { usePushTaps } from '@/lib/push';
import { colors } from '@/theme';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, error] = useFonts({
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
  });
  // The last run's data, read from the phone before the first frame so screens open filled in.
  const [cached, setCached] = useState(false);

  // Portrait everywhere; only the fullscreen chart turns the phone.
  useEffect(() => {
    lockPortrait();
  }, []);

  // Coming back to the app shows the lock screen (Face ID, or the PIN).
  useAppLock();

  // A tapped push (a buy waiting for your approval) opens its grant once the navigator is up.
  usePushTaps((loaded || !!error) && cached);

  useEffect(() => {
    Promise.all([cacheReady, i18nReady, viewNetworkReady]).then(() => setCached(true));
  }, []);

  useEffect(() => {
    if ((loaded || error) && cached) SplashScreen.hideAsync();
  }, [loaded, error, cached]);

  if ((!loaded && !error) || !cached) return null;

  return (
    <>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.bg },
          animation: 'fade',
        }}
      >
        <Stack.Screen name="settings" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
        <Stack.Screen name="search" options={{ animation: 'slide_from_bottom' }} />
        <Stack.Screen name="pair" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
        <Stack.Screen name="ask" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
        <Stack.Screen
          name="add-money/index"
          options={{ presentation: 'transparentModal', animation: 'fade', contentStyle: { backgroundColor: 'transparent' } }}
        />
        <Stack.Screen
          name="add-money/receive"
          options={{ presentation: 'transparentModal', animation: 'fade', contentStyle: { backgroundColor: 'transparent' } }}
        />
        <Stack.Screen name="share/[handle]" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
      </Stack>
      {/* Where you live + "not a US person": opened by any Buy button or a 451 from the server. */}
      <ResidenceSheet />
      {/* Last, so it covers everything else when the app is locked. */}
      <AppLock />
    </>
  );
}
