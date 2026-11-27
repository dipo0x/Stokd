import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import { Instrument_Serif, Onest } from 'next/font/google';
import { themeScript } from '@/components/ThemeToggle';
import { Providers } from '@/lib/providers';
import './globals.css';

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#fbfaf6' },
    { media: '(prefers-color-scheme: dark)', color: '#0c0b0a' },
  ],
};

// Onest as a variable font (every weight, smooth optical sizes); Instrument Serif italic for the accent words in headlines.
const font = Onest({ subsets: ['latin'], variable: '--font' });
const display = Instrument_Serif({ subsets: ['latin'], weight: '400', style: ['normal', 'italic'], variable: '--font-display' });

export const metadata: Metadata = { title: 'Stokd', description: 'Buy tokenized stocks on Base on your own or with friends in a squad, and let your AI help within limits you sign.' };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // The per-request CSP nonce from src/proxy.ts; the theme script runs before paint, so it needs it.
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    <html lang="en" className={`${font.variable} ${display.variable}`} suppressHydrationWarning>
      <head>
        {/* A fixed constant (no user or server data), allowed by the CSP nonce. */}
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
