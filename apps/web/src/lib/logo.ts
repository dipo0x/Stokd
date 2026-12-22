/**
 * Stock logos live on api.coinbase.com/v1/tokenized-stocks/images (older rows: metadata.coinbase.com) for stocks on Base, and xstocks-metadata.backed.fi (stocks bought on
 * Solana). Coinbase's host is blocked outright by some networks and ISPs (DNS and all).
 * Sending them through the site's own image optimizer means the browser only ever talks to stokdapp.xyz:
 * Vercel fetches the logo once, caches it, and serves it resized. The host must stay in
 * `images.remotePatterns` (next.config.ts), so the optimizer can't be used as an open proxy.
 */
const PROXIED = new Set(['metadata.coinbase.com', 'api.coinbase.com', 'xstocks-metadata.backed.fi']);

/** `width` must be one of Next's image sizes (16, 32, 48, 64, 96, 128, 256, 384). 96 covers logos up to 48px on retina. */
export function logoSrc(url: string, width = 96): string {
  try {
    if (!PROXIED.has(new URL(url).hostname)) return url;
  } catch {
    return url;
  }
  return `/_next/image?url=${encodeURIComponent(url)}&w=${width}&q=75`;
}
