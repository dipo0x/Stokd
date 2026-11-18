import { router } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { Ambient, topGlows } from '@/components/Ambient';
import { sendEmailCode, signOut as endSession, restoreSession, verifyEmailCode, type Session } from '@/lib/api';
import { preloadHome } from '@/lib/preload';
import {
  createPasskey,
  isNoPasskey,
  isPasskeyCancel,
  isPasskeyMisconfigured,
  passkeysSupported,
  signInWithPasskeyCredential,
} from '@/lib/passkey';
import { passkeyEnabled, setPasskeyEnabled, unlockWithBiometrics } from '@/lib/unlock';
import { createAccount, discardWallet, hasWallet, restoreAccount, signInWithPasskey, signOut, walletAddress } from '@/lib/wallet';
import { ease } from '@/motion';
import { colors } from '@/theme';

import { OnboardingHeader } from './OnboardingHeader';
import { Profile } from './Profile';
import { RestorePhrase } from './RestorePhrase';
import { EmailLogin } from './EmailLogin';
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
  /** New account, or bringing an existing one to this phone. */
  const [mode, setMode] = useState<'create' | 'restore'>('create');
  /** Proof that the email was confirmed with a code. The profile step hands it to the server. */
  const [proof, setProof] = useState<string | undefined>();
  const [restored, setRestored] = useState<'pending' | 'home' | 'locked' | 'onboarding'>('pending');
  const [splashHeld, setSplashHeld] = useState(false);
  const splashOpacity = useSharedValue(1);

  // Pick up where the person left off while the splash plays.
  useEffect(() => {
    restoreSession()
      .catch(() => ({ status: 'signed-out' }) as const)
      .then((result) => {
        if (result.status === 'ready') {
          // A login with no wallet on this phone (older sign-in, or the wallet was removed): start over.
          return hasWallet().then(async (ok) => {
            if (!ok) {
              await signOut().catch(() => {});
              return setRestored('onboarding');
            }
            // Fill Home while the splash and Face ID are still up.
            preloadHome(result.user);
            setRestored('home');
          });
        }
        if (result.status === 'needs-profile') {
          // The account was started but the email was never confirmed here: do that first.
          setMode('create');
          setStep(1);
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
      passkeyEnabled().then(async (on) => {
        // They turned the passkey off: straight in. Otherwise Face ID is the way back.
        if (!on || (await unlockWithBiometrics())) router.replace('/home');
        else setRestored('locked');
      });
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

  const [pending, setPending] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Continue with passkey: the system passkey sheet (Face ID, iCloud Keychain) signs in. When this phone
  // has no Stokd passkey, or the build can't do passkeys, Face ID opens the wallet on this phone instead.
  const authenticate = async () => {
    if (pending) return;
    setPending(true);
    setAuthError(null);
    try {
      if (passkeysSupported()) {
        try {
          const next = await signInWithPasskeyCredential();
          setSession(next);
          // The passkey opened the account. Sending money still needs its wallet on this phone.
          const local = (await hasWallet()) ? (await walletAddress()).toLowerCase() : null;
          if (local !== next.address.toLowerCase()) {
            setMode('restore');
            setStep(3);
            return;
          }
          if (next.user?.handle) finish();
          else startCreate();
          return;
        } catch (e) {
          if (isPasskeyCancel(e)) return;
          if (isPasskeyMisconfigured(e)) console.warn('[passkey] associated domain or AASA is wrong:', e);
          // No passkey yet (an older account, or one made before passkeys): the wallet path below.
          else if (!isNoPasskey(e)) throw e;
        }
      }
      if (!(await hasWallet())) {
        // Nothing on this phone: it may be a new phone, so confirm the email and use the recovery phrase.
        startRestore();
        return;
      }
      if (!(await unlockWithBiometrics())) return;
      const next = await signInWithPasskey();
      if (!next) return;
      setSession(next);
      if (!next.user?.handle) return startCreate();
      // Signed in the old way: offer a real passkey so next time is one Face ID tap on any of their devices.
      if (passkeysSupported()) offerPasskey();
      else finish();
    } catch (e) {
      setAuthError(e instanceof Error ? e.message : 'Couldn’t sign in. Try again.');
    } finally {
      setPending(false);
    }
  };

  // Right after the account is made: offer Face ID for next time, as a prompt over the finished profile.
  const offerPasskey = () =>
    Alert.alert('Continue with passkey next time?', 'Open Stokd with Face ID. No email code, no typing.', [
      {
        text: 'Not now',
        style: 'cancel',
        onPress: async () => {
          await setPasskeyEnabled(false);
          finish();
        },
      },
      {
        text: 'Turn on',
        isPreferred: true,
        onPress: async () => {
          // A real passkey when the build has it: Face ID saves it to iCloud Keychain. Otherwise confirm
          // Face ID works now, so the first return isn't the first time it is asked.
          if (passkeysSupported()) {
            try {
              await createPasskey();
              await setPasskeyEnabled(true);
            } catch (e) {
              if (!isPasskeyCancel(e)) {
                console.warn('[passkey] could not make a passkey:', e);
                Alert.alert('Passkey not saved', e instanceof Error ? e.message : 'Try again from Welcome next time.');
              }
            }
          } else if (await unlockWithBiometrics()) await setPasskeyEnabled(true);
          finish();
        },
      },
    ]);

  const startCreate = () => {
    setMode('create');
    setStep(1);
  };

  const startRestore = () => {
    setMode('restore');
    setStep(1);
  };

  const verifyEmail = async (email: string, code: string) => {
    const result = await verifyEmailCode(email, code);
    if (mode === 'create' && result.existing) {
      throw new Error('That email already has a Stokd account. Go back and choose “I already have an account”.');
    }
    if (mode === 'restore' && !result.existing) throw new Error('No Stokd account uses that email.');
    setProof(result.proof);
    if (mode === 'restore') return setStep(3);
    const next = await createAccount();
    setSession(next);
    if (next.user?.handle) finish();
    else setStep(2);
  };

  const restore = async (phrase: string) => {
    const next = await restoreAccount(phrase);
    if (!next.user?.handle) {
      await discardWallet();
      await endSession().catch(() => {});
      throw new Error('That phrase doesn’t belong to an existing Stokd account.');
    }
    setSession(next);
    finish();
  };

  return (
    <View style={styles.root}>
      {/* The soft top glow is on every step except the email one, which stays plain. */}
      <Layer visible={step !== 1}>
        <Ambient glows={topGlows} />
      </Layer>

      <Layer visible={step === 0}>
        <Welcome
          active={started && step === 0}
          onContinue={authenticate}
          busy={pending}
          onSignIn={unlock}
          signInLabel={restored === 'locked' ? 'Unlock with Face ID' : undefined}
          onEmail={startCreate}
          error={authError}
        />
      </Layer>
      <Layer visible={step === 1}>
        <EmailLogin
          active={started && step === 1}
          onSendCode={sendEmailCode}
          onVerify={verifyEmail}
          title={mode === 'create' ? 'Your email' : 'Confirm your email'}
        />
      </Layer>
      <Layer visible={step === 2}>
        <Profile active={started && step === 2} session={session} emailProof={proof} onDone={offerPasskey} />
      </Layer>
      <Layer visible={step === 3}>
        <RestorePhrase active={started && step === 3} onRestore={restore} />
      </Layer>
      <Layer visible={step > 0}>
        <OnboardingHeader step={step} onBack={() => setStep((s) => (s === 3 ? 1 : Math.max(0, s - 1)))} />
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
