import { useEmbeddedEthereumWallet, useLoginWithEmail, usePrivy } from '@privy-io/expo';
import { useLoginWithPasskey, useSignupWithPasskey } from '@privy-io/expo/passkey';

type Bridge = {
  ready: boolean;
  signedIn: boolean;
  sendCode: (email: string) => Promise<unknown>;
  loginWithCode: (email: string, code: string) => Promise<unknown>;
  signup: (relyingParty: string) => Promise<unknown>;
  login: (relyingParty: string) => Promise<unknown>;
  logout: () => Promise<void>;
  wallets: ReturnType<typeof useEmbeddedEthereumWallet>['wallets'];
  createWallet: () => Promise<unknown>;
};

const ref: { current: Bridge | null } = { current: null };

/**
 * Privy's API is React hooks; the rest of the app calls plain functions. This component sits inside
 * the provider and keeps the latest hook values where wallet.ts can reach them.
 */
export function PrivyBridge() {
  const { user, isReady, logout } = usePrivy();
  const email = useLoginWithEmail();
  const { signupWithPasskey } = useSignupWithPasskey();
  const { loginWithPasskey } = useLoginWithPasskey();
  const { wallets, create } = useEmbeddedEthereumWallet();
  ref.current = {
    ready: isReady,
    signedIn: !!user,
    sendCode: (address) => email.sendCode({ email: address }),
    loginWithCode: (address, code) => email.loginWithCode({ email: address, code }),
    signup: (relyingParty) => signupWithPasskey({ relyingParty }),
    login: (relyingParty) => loginWithPasskey({ relyingParty }),
    logout: () => logout(),
    wallets,
    createWallet: () => create(),
  };
  return null;
}

/** Polls until `pick` returns something, or gives up. */
export async function waitFor<T>(pick: (b: Bridge) => T | null | undefined | false, ms: number, what: string): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const b = ref.current;
    const v = b ? pick(b) : null;
    if (v) return v as T;
    if (Date.now() > end) throw new Error(`${what} took too long. Try again.`);
    await new Promise((r) => setTimeout(r, 250));
  }
}

export const bridge = () => {
  if (!ref.current) throw new Error('The wallet is still starting. Try again in a moment.');
  return ref.current;
};
