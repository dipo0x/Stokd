// keys.coinbase.com returns to the app on <link>/mobile-wallet-protocol. expo-web-browser consumes
// that link itself, so the router should not try to open it as a screen.
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }) {
  if (path.includes('mobile-wallet-protocol')) return initial ? '/' : null;
  return path;
}
