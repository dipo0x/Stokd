import type { NextConfig } from 'next';

const isProd = process.env.NODE_ENV === 'production';

/**
 * Security headers on every response. The Content-Security-Policy is per request (it carries a nonce), so it
 * is set in src/proxy.ts, not here.
 */
const securityHeaders = [
  // Clickjacking: never framed (CSP frame-ancestors 'none' says the same for modern browsers).
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // Nothing on the site uses these. Passkeys run inside the Base Account popup, under its own origin.
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), hid=()' },
  // Isolates the browsing context, but still lets the Base Account wallet popup talk back via postMessage.
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
  { key: 'X-DNS-Prefetch-Control', value: 'off' },
  // HTTPS only, for two years, subdomains included. Production only (browsers ignore it over plain http anyway).
  ...(isProd ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' }] : []),
];

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Hides the round "N" badge Next.js draws in the corner while running locally. Compile and runtime errors still show.
  devIndicators: false,
  // Only the hosts the site actually shows images from, so the optimiser can't be used as an open image proxy.
  images: {
    // Logos never change, so the optimiser keeps each one for 30 days instead of its 4-hour default.
    minimumCacheTTL: 60 * 60 * 24 * 30,
    remotePatterns: [
      { protocol: 'https', hostname: 'metadata.coinbase.com' },
      // Coinbase's tokenized-stock logos now come from its API host; only the image path, never the rest of the API.
      { protocol: 'https', hostname: 'api.coinbase.com', pathname: '/v1/tokenized-stocks/images/**' },
      // Logos of stocks bought on Solana (xStocks), PNGs only under this path.
      { protocol: 'https', hostname: 'xstocks-metadata.backed.fi', pathname: '/logos/**' },
    ],
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default config;
