import {
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold,
  useFonts,
} from '@expo-google-fonts/plus-jakarta-sans';
import { PrivyProvider } from '@privy-io/expo';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';

import { base, baseSepolia } from 'viem/chains';

import { cacheReady } from '@/lib/cache';
import { lockPortrait } from '@/lib/orientation';
import { PrivyBridge } from '@/lib/privyBridge';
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

  useEffect(() => {
    cacheReady.then(() => setCached(true));
  }, []);

  useEffect(() => {
    if ((loaded || error) && cached) SplashScreen.hideAsync();
  }, [loaded, error, cached]);

  if ((!loaded && !error) || !cached) return null;

  return (
    <PrivyProvider
      appId={process.env.EXPO_PUBLIC_PRIVY_APP_ID ?? ''}
      clientId={process.env.EXPO_PUBLIC_PRIVY_CLIENT_ID}
      supportedChains={[base, baseSepolia]}
      config={{ embedded: { ethereum: { createOnLogin: 'users-without-wallets' } } }}
    >
      <PrivyBridge />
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
    </PrivyProvider>
  );
}
