/**
 * Stock logos live on api.coinbase.com/v1/tokenized-stocks/images, formerly metadata.coinbase.com (and xstocks-metadata.backed.fi for the Solana ones); Coinbase's host some networks and ISPs block outright (DNS and all).
 * Like the website, the app fetches them through stokdapp.xyz's image optimizer instead: Vercel fetches each
 * logo once, caches it and serves it resized, so the phone only ever talks to our own domain.
 * (The website only proxies hosts listed in its next.config.ts `images.remotePatterns`.)
 */
const PROXIED = new Set(['metadata.coinbase.com', 'api.coinbase.com', 'xstocks-metadata.backed.fi']);
const OPTIMIZER = 'https://www.stokdapp.xyz/_next/image';

/** `width` must be one of Next's image sizes (16, 32, 48, 64, 96, 128, 256, 384). 128 covers a 48pt badge at 3x close enough. */
export function logoSrc(url: string, width = 128): string {
  try {
    if (!PROXIED.has(new URL(url).hostname)) return url;
  } catch {
    return url;
  }
  return `${OPTIMIZER}?url=${encodeURIComponent(url)}&w=${width}&q=75`;
}
