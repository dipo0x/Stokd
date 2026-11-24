import { router } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, AppState, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { Ambient, topGlows } from '@/components/Ambient';
import { t as tr, useT } from '@/lib/i18n';
import { passkeyCount, sendEmailCode, signOut as endSession, restoreSession, verifyEmailCode, type Session } from '@/lib/api';
import { preloadHome } from '@/lib/preload';
import {
  createPasskey,
  isNoPasskey,
  isPasskeyCancel,
  isPasskeyExisting,
  forgetPasskey,
  isPasskeyMisconfigured,
  passkeyErrorText,
  passkeysSupported,
  signInWithPasskeyCredential,
} from '@/lib/passkey';
import { passkeyEnabled, setPasskeyEnabled, unlockWithBiometrics } from '@/lib/unlock';
import { createAccount, discardWallet, hasWallet, restoreAccount, signInWithPasskey, signOut, walletAddress } from '@/lib/wallet';
import { ease } from '@/motion';
import { colors } from '@/theme';

import { OnboardingHeader } from './OnboardingHeader';
import { PasskeyStep } from './PasskeyStep';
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
  const t = useT();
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

  // The splash dissolves once it has been up long enough and the app knows where to go (and that
  // isn't straight Home). Marked while rendering; the effect below runs the dissolve.
  if (!started && splashHeld && restored !== 'pending' && restored !== 'home') setStarted(true);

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
    splashOpacity.set(withTiming(0, { duration: SPLASH_DISSOLVE, easing: ease.out }));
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

  // A passkey opened the account. Sending money still needs its wallet on this phone.
  const enterWith = async (next: Session & { wallet?: 'passkey' | 'phone' }) => {
    if (next.wallet === 'passkey') {
      // Made on the website: its wallet is the passkey itself, which the app can't sign with yet.
      await endSession().catch(() => {});
      Alert.alert(tr('onboarding.passkey.webTitle'), tr('onboarding.passkey.webBody'));
      return;
    }
    setSession(next);
    const local = (await hasWallet()) ? (await walletAddress()).toLowerCase() : null;
    if (local !== next.address.toLowerCase()) {
      // The recovery phrase must open this account's wallet, as on the email path.
      expected.current = next.address.toLowerCase();
      setMode('restore');
      setStep(3);
      return;
    }
    if (next.user?.handle) finish();
    else startCreate();
  };

  // Continue with passkey: the system passkey sheet (Face ID, iCloud Keychain) signs in. When this phone
  // has no Stokd passkey, or the build can't do passkeys, Face ID opens the wallet on this phone instead.
  const authenticate = async () => {
    if (pending) return;
    setPending(true);
    setAuthError(null);
    try {
      if (passkeysSupported()) {
        try {
          // Quiet: the sheet only comes up when this phone has a Stokd passkey, so "no passkey" is known at once.
          await enterWith(await signInWithPasskeyCredential({ quiet: true }));
          return;
        } catch (e) {
          if (isPasskeyCancel(e)) return;
          // No Stokd passkey on this phone and no wallet either: someone new. Sign-up starts with the passkey.
          if (isNoPasskey(e) && !(e instanceof Error) && !(await hasWallet())) return await startPasskeySignUp();
          // No passkey yet, or iOS refused the request (the app isn't associated with the site, the sheet
          // failed): the passkey is a shortcut, never the only way in, so fall back to Face ID over the
          // wallet on this phone below. A server error is a real failure and is shown.
          const fromServer = e instanceof Error && !isNoPasskey(e);
          if (fromServer) throw e;
          if (isPasskeyMisconfigured(e) || !isNoPasskey(e)) console.warn('[passkey] falling back to the wallet:', passkeyErrorText(e));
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
      await offerPasskey(next.user.handle);
    } catch (e) {
      setAuthError(e instanceof Error ? e.message : tr('onboarding.welcome.signInFailed'));
    } finally {
      setPending(false);
    }
  };

  // The passkey step (the member card). After sign-up it is always shown; after signing in another way it is
  // only shown when the account has no passkey yet, so a returning person isn't asked every time.
  const [passkeyHandle, setPasskeyHandle] = useState('');
  const passkeyAfterSignUp = useRef(false);
  /** Sign-up that began with the passkey: passkey, then email, then profile. */
  const [passkeyFirst, setPasskeyFirst] = useState(false);
  /** The passkey made during this sign-up, so it can be undone if the email belongs to another account. */
  const madePasskey = useRef<string | null>(null);

  // New account, passkey first: the wallet is made on this phone (and signed in, so the passkey can be tied to
  // it), then the member card asks for the passkey. Email and profile come after.
  const startPasskeySignUp = async () => {
    const next = await createAccount();
    setSession(next);
    if (next.user?.handle) return finish();
    passkeyAfterSignUp.current = true;
    setPasskeyFirst(true);
    setPasskeyHandle('');
    setStep(4);
  };
  const offerPasskey = async (handle: string | null | undefined, afterSignUp = false) => {
    if (!afterSignUp) {
      if (!passkeysSupported()) return finish();
      const count = await passkeyCount().catch(() => 1);
      if (count > 0) return finish();
    }
    passkeyAfterSignUp.current = afterSignUp;
    setPasskeyHandle(handle ?? '');
    setStep(4);
  };

  // A real passkey when the build has it: Face ID saves it to iCloud Keychain. Otherwise confirm Face ID
  // works now, so the first return isn't the first time it is asked. False when the person cancelled.
  const makePasskey = async () => {
    if (passkeysSupported()) {
      try {
        madePasskey.current = await createPasskey();
      } catch (e) {
        if (isPasskeyCancel(e)) return false;
        // Already in this iCloud Keychain (made on another of their devices): nothing more to do.
        if (!isPasskeyExisting(e)) {
          console.warn('[passkey] could not make a passkey:', passkeyErrorText(e));
          throw e instanceof Error ? e : new Error(tr('onboarding.passkey.failed'));
        }
      }
    } else if (!(await unlockWithBiometrics())) return false;
    await setPasskeyEnabled(true);
    if (passkeyFirst) startCreate();
    else finish();
    return true;
  };

  const skipPasskey = async () => {
    // Right after sign-up, "Not now" also means no Face ID on return, as before.
    if (passkeyAfterSignUp.current) await setPasskeyEnabled(false);
    if (passkeyFirst) startCreate();
    else finish();
  };

  // Back: restore returns to email; passkey-first sign-up goes email -> passkey -> Welcome.
  const back = () => {
    if (step === 3) return setStep(1);
    if (step === 4) {
      setPasskeyFirst(false);
      return setStep(0);
    }
    if (step === 1 && passkeyFirst) return setStep(4);
    setStep(Math.max(0, step - 1));
  };

  const startCreate = () => {
    setMode('create');
    setStep(1);
  };

  const startRestore = () => {
    setMode('restore');
    setStep(1);
  };

  /** The account this email belongs to, when it already has one. The recovery phrase must open this wallet. */
  const expected = useRef<string | null>(null);

  // Continue with email: one path for both. A known email signs in (straight in if its wallet is on this phone,
  // with the recovery phrase if not); a new email makes the account.
  const verifyEmail = async (email: string, code: string) => {
    const result = await verifyEmailCode(email, code);
    setProof(result.proof);
    const here = (await hasWallet()) ? (await walletAddress()).toLowerCase() : null;

    if (result.existing) {
      // Coming back, not signing up: the passkey just made for a new account isn't needed.
      if (madePasskey.current) {
        await forgetPasskey(madePasskey.current);
        madePasskey.current = null;
      }
      setPasskeyFirst(false);
      // An older server doesn't say which wallet the account uses: try the wallet on this phone, and if that
      // isn't the account, ask for the recovery phrase. A known email never makes a new account.
      if (!result.address) {
        if (here) {
          const next = await signInWithPasskey();
          if (next?.user?.handle) {
            setSession(next);
            return offerPasskey(next.user.handle);
          }
          await endSession().catch(() => {});
        }
        expected.current = null;
        return setStep(3);
      }
      if (here === result.address.toLowerCase()) {
        const next = await signInWithPasskey();
        if (!next) throw new Error(tr('onboarding.welcome.signInFailed'));
        setSession(next);
        return next.user?.handle ? offerPasskey(next.user.handle) : setStep(2);
      }
      expected.current = result.address.toLowerCase();
      return setStep(3);
    }

    // New email. A wallet already on this phone that belongs to another account must not be reused for it.
    const next = await createAccount();
    if (next.user?.handle) {
      await endSession().catch(() => {});
      throw new Error(tr('onboarding.email.phoneTaken', { handle: next.user.handle }));
    }
    setSession(next);
    setStep(2);
  };

  const restore = async (phrase: string) => {
    const next = await restoreAccount(phrase);
    if (expected.current && next.address.toLowerCase() !== expected.current) {
      await discardWallet();
      await endSession().catch(() => {});
      throw new Error(tr('onboarding.restore.wrongWallet'));
    }
    if (!next.user?.handle) {
      await discardWallet();
      await endSession().catch(() => {});
      throw new Error(tr('onboarding.restore.notFound'));
    }
    setSession(next);
    await offerPasskey(next.user.handle);
  };

  // Signing in is automatic: as the app opens, the passkey sheet comes up by itself when this phone has a
  // Stokd passkey (quietly, so a phone without one never sees a prompt). Saying no, or having no passkey,
  // leaves the Welcome screen with its buttons and no error. A phone without passkey support but with a
  // wallet and Face ID turned on goes straight to Face ID as before.
  const autoTried = useRef(false);
  useEffect(() => {
    if (!started || step !== 0 || restored !== 'onboarding' || autoTried.current) return;
    if (passkeysSupported()) {
      // Marked when it actually runs, so an effect cleaned up before the timer fires still gets its try.
      const autoSignIn = () => {
        if (autoTried.current) return;
        autoTried.current = true;
        setPending(true);
        signInWithPasskeyCredential({ quiet: true })
          .then(enterWith)
          .catch((e) => {
            // A server error is worth showing; a cancel, no passkey or a refused sheet just shows Welcome.
            if (e instanceof Error && !isNoPasskey(e)) setAuthError(e.message);
            else if (!isPasskeyCancel(e) && !isNoPasskey(e)) console.warn('[passkey] automatic sign-in skipped:', passkeyErrorText(e));
          })
          .finally(() => setPending(false));
      };
      const timer = setTimeout(autoSignIn, 0);
      return () => clearTimeout(timer);
    }
    autoTried.current = true;
    Promise.all([hasWallet(), passkeyEnabled()]).then(([wallet, on]) => {
      if (wallet && on) void authenticate();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started, step, restored]);

  // Cancelled Face ID on a remembered session: ask again the next time they come back to the app. Only a return
  // from the background counts; the Face ID sheet itself makes the app briefly inactive, which would loop.
  const lastState = useRef(AppState.currentState);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      const from = lastState.current;
      lastState.current = next;
      if (next === 'active' && from === 'background' && restored === 'locked') void unlock();
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restored]);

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
          onEmail={startCreate}
          error={authError}
        />
      </Layer>
      <Layer visible={step === 1}>
        <EmailLogin
          active={started && step === 1}
          onSendCode={sendEmailCode}
          onVerify={verifyEmail}
          title={mode === 'create' ? t('onboarding.email.title') : t('onboarding.email.confirmTitle')}
        />
      </Layer>
      <Layer visible={step === 2}>
        <Profile active={started && step === 2} session={session} emailProof={proof} onDone={(user) => (passkeyFirst ? finish() : offerPasskey(user.handle, true))} />
      </Layer>
      <Layer visible={step === 3}>
        <RestorePhrase active={started && step === 3} onRestore={restore} />
      </Layer>
      <Layer visible={step === 4}>
        <PasskeyStep
          active={started && step === 4}
          handle={passkeyHandle || tr('onboarding.passkey.you')}
          supported={passkeysSupported()}
          onCreate={makePasskey}
          onSkip={skipPasskey}
        />
      </Layer>
      {/* After sign-up there's no way back from the passkey step (the account is made; "Not now" moves on).
          When sign-up starts with it, back returns to Welcome. */}
      <Layer visible={step > 0 && (step !== 4 || passkeyFirst)}>
        <OnboardingHeader
          passkeyFirst={passkeyFirst} step={step} onBack={back} />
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
