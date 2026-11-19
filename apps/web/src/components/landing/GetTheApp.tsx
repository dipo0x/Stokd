'use client';

import { useEffect, useRef, useState } from 'react';

/** Where the iPhone app lives (TestFlight or App Store). Set NEXT_PUBLIC_IOS_APP_URL; until then the button says the app is in testing. */
const IOS_URL = process.env.NEXT_PUBLIC_IOS_APP_URL ?? '';

const Apple = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <path d="M16.37 12.6c-.02-2.3 1.88-3.4 1.96-3.46-1.07-1.56-2.73-1.78-3.32-1.8-1.41-.14-2.76.83-3.48.83-.72 0-1.82-.81-3-.79-1.54.02-2.96.9-3.76 2.28-1.6 2.78-.41 6.9 1.15 9.16.76 1.1 1.67 2.34 2.86 2.3 1.15-.05 1.58-.74 2.97-.74 1.38 0 1.77.74 2.98.72 1.23-.02 2.01-1.12 2.76-2.23.87-1.28 1.23-2.52 1.25-2.58-.03-.01-2.4-.92-2.42-3.65zM14.1 5.86c.63-.77 1.06-1.83.94-2.89-.91.04-2.01.61-2.66 1.37-.58.67-1.09 1.75-.95 2.79 1.01.08 2.04-.51 2.67-1.27z" />
  </svg>
);

/**
 * "Get the app": opens the iPhone app link with a QR code to scan on desktop, like Desk's.
 * With no link configured it still opens, and says the app is in testing instead of pointing nowhere.
 */
export function GetTheApp({ size = 'sm' }: { size?: 'sm' | 'lg' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  const qr = IOS_URL ? `https://api.qrserver.com/v1/create-qr-code/?size=320x320&margin=0&data=${encodeURIComponent(IOS_URL)}` : '';
  return (
    <div className="o-getapp" ref={ref}>
      <button type="button" className={`o-btn o-btn-app ${size === 'sm' ? 'sm' : ''}`} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Apple /> Get the app
      </button>
      {open && (
        <div className="o-getapp-pop" role="dialog" aria-label="Get the Stokd app">
          <b>Stokd for iPhone</b>
          {IOS_URL ? (
            <>
              <p>Scan with your iPhone camera, or open the link on your phone. Face ID is your wallet; nothing to write down.</p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="o-getapp-qr" src={qr} alt="QR code for the Stokd iPhone app" width={160} height={160} />
              <a className="o-btn" href={IOS_URL} target="_blank" rel="noreferrer"><Apple /> Open on iPhone</a>
            </>
          ) : (
            <p>The iPhone app is in testing and opens to everyone soon. Until then, everything works in the web app.</p>
          )}
        </div>
      )}
    </div>
  );
}
