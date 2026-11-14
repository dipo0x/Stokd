import { router } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { Ambient, topGlows } from '@/components/Ambient';
import { restoreSession, type Session } from '@/lib/api';
import { preloadHome } from '@/lib/preload';
import { unlockWithBiometrics } from '@/lib/unlock';
import { isUserCancel, signInWithBaseAccount } from '@/lib/wallet';
import { ease } from '@/motion';
import { colors } from '@/theme';

import { OnboardingHeader } from './OnboardingHeader';
import { Passkey } from './Passkey';
import { Profile } from './Profile';
import { Splash } from './Splash';
import { Welcome } from './Welcome';

// Prototype timings: splash dissolves after 2s over 0.6s; steps smart-animate in 0.45s.
const SPLASH_HOLD = 2000;
const SPLASH_DISSOLVE = 600;
const STEP_DURATION = 450;

function Layer({ visible, children }: { visible: boolean; children: ReactNode }) {
  const style = useAnimatedStyle(() => ({
    opacity: withTiming(visible ? 1 : 0, { duration: STEP_DURATION, easing: ease.out }),
  }));
  return (
    <Animated.View pointerEvents={visible ? 'box-none' : 'none'} style={[StyleSheet.absoluteFill, style]}>
      {children}
    </Animated.View>
  );
}

export function OnboardingFlow() {
  const [showSplash, setShowSplash] = useState(true);
  const [started, setStarted] = useState(false);
  const [step, setStep] = useState(0);
  const [session, setSession] = useState<Session | null>(null);
  /** Which button is waiting on the passkey sheet, if any. */
  const [pending, setPending] = useState<'create' | 'signIn' | null>(null);
  const [authError, setAuthError] = useState<{ from: 'create' | 'signIn'; message: string } | null>(null);
  const [restored, setRestored] = useState<'pending' | 'home' | 'locked' | 'onboarding'>('pending');
  const [splashHeld, setSplashHeld] = useState(false);
  const splashOpacity = useSharedValue(1);

  // Pick up where the person left off while the splash plays.
  useEffect(() => {
    restoreSession()
      .catch(() => ({ status: 'signed-out' }) as const)
      .then((result) => {
        if (result.status === 'ready') {
          // Fill Home while the splash and Face ID are still up.
          preloadHome(result.user);
          return setRestored('home');
        }
        if (result.status === 'needs-profile') {
          setSession(result.session);
          setStep(2);
        }
        setRestored('onboarding');
      });
    const hold = setTimeout(() => setSplashHeld(true), SPLASH_HOLD);
    return () => clearTimeout(hold);
  }, []);

  useEffect(() => {
    if (!splashHeld || restored === 'pending') return;
    // Remembered: Face ID is the only step back in. Cancelling leaves the Welcome screen with
    // an unlock button, never the Coinbase sheet.
    if (restored === 'home') {
      unlockWithBiometrics().then((ok) => (ok ? router.replace('/home') : setRestored('locked')));
      return;
    }
    setStarted(true);
    splashOpacity.value = withTiming(0, { duration: SPLASH_DISSOLVE, easing: ease.out });
    const unmount = setTimeout(() => setShowSplash(false), SPLASH_DISSOLVE);
    return () => clearTimeout(unmount);
  }, [splashHeld, restored, splashOpacity]);

  const splashStyle = useAnimatedStyle(() => ({ opacity: splashOpacity.value }));

  const finish = () => router.replace('/home');

  const unlock = async () => {
    if (await unlockWithBiometrics()) finish();
  };

  // Same passkey sheet for both buttons: it creates a new passkey or uses an existing one.
  const signIn = async (from: 'create' | 'signIn') => {
    setPending(from);
    setAuthError(null);
    try {
      const next = await signInWithBaseAccount();
      setSession(next);
      if (next.user?.handle) finish();
      else setStep(2);
    } catch (err) {
      if (!isUserCancel(err)) {
        setAuthError({ from, message: err instanceof Error ? err.message : 'Something went wrong' });
      }
    } finally {
      setPending(null);
    }
  };

  return (
    <View style={styles.root}>
      <Ambient glows={topGlows} />

      <Layer visible={step === 0}>
        <Welcome
          active={started && step === 0}
          onContinue={() => setStep(1)}
          onSignIn={restored === 'locked' ? unlock : () => signIn('signIn')}
          signInLabel={restored === 'locked' ? 'Unlock with Face ID' : undefined}
          signingIn={pending === 'signIn'}
          error={authError?.from === 'signIn' ? authError.message : null}
        />
      </Layer>
      <Layer visible={step === 1}>
        <Passkey
          active={started && step === 1}
          onCreate={() => signIn('create')}
          creating={pending === 'create'}
          error={authError?.from === 'create' ? authError.message : null}
        />
      </Layer>
      <Layer visible={step === 2}>
        <Profile active={started && step === 2} session={session} onDone={finish} />
      </Layer>
      <Layer visible={step > 0}>
        <OnboardingHeader step={step} onBack={() => setStep((s) => Math.max(0, s - 1))} />
      </Layer>

      {showSplash && (
        <Animated.View pointerEvents={started ? 'none' : 'auto'} style={[StyleSheet.absoluteFill, splashStyle]}>
          <Splash />
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
});
