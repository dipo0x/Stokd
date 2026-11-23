import { NextResponse, type NextRequest } from 'next/server';

/**
 * Per-request Content-Security-Policy with a fresh script nonce. Next reads the nonce from the request's CSP
 * header and puts it on its own scripts; the root layout puts it on the theme script. The other security
 * headers (HSTS, frame, sniffing, referrer, permissions, COOP) are static and live in next.config.ts.
 */

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8787';
const isDev = process.env.NODE_ENV === 'development';

function origin(url: string) {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

/** Hosts the Base Account SDK talks to from this page (the passkey popup itself is its own window). */
const WALLET = ['https://keys.coinbase.com', 'https://rpc.wallet.coinbase.com', 'https://chain-proxy.wallet.coinbase.com', 'https://mainnet.base.org'];
/** Stock logos (Coinbase's tokenized-stock metadata, and the xStocks issuer's for stocks bought on Solana) and the "Get the app" QR code. */
const IMAGES = ['https://metadata.coinbase.com', 'https://xstocks-metadata.backed.fi', 'https://api.qrserver.com'];

export function csp(nonce: string) {
  return [
    `default-src 'self'`,
    // 'strict-dynamic' lets Next's nonced runtime load its own chunks; hosts and 'self' are the fallback for old browsers.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? ` 'unsafe-eval'` : ''}`,
    // Inline style attributes (React style={}) and the wallet SDK's injected <style> need this; styles cannot run code.
    `style-src 'self' 'unsafe-inline'`,
    `img-src 'self' data: blob: ${IMAGES.join(' ')}`,
    `font-src 'self' data:`,
    `connect-src 'self' ${[origin(API_URL), ...WALLET].filter(Boolean).join(' ')}${isDev ? ' ws: wss:' : ''}`,
    `frame-src 'none'`,
    `worker-src 'self' blob:`,
    `manifest-src 'self'`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `frame-ancestors 'none'`,
    ...(isDev ? [] : ['upgrade-insecure-requests']),
  ].join('; ');
}

export function proxy(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const policy = csp(nonce);

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', policy);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', policy);
  return response;
}

export const config = {
  matcher: [
    {
      // Pages only: not build assets, image optimisation, icons or files in public/ (anything with an extension).
      source: '/((?!_next/static|_next/image|favicon.ico|.*\\.[a-zA-Z0-9]+$).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
