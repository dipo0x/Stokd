import Link from 'next/link';
import { Mark } from '@/components/Mark';

export function Nav() {
  return (
    <header className="lp-nav">
      <Link href="/" className="lp-brand"><Mark />Stokd</Link>
      <nav className="lp-links" aria-label="Sections">
        <a href="#ask">Ask Stokd</a>
        <a href="#squads">Squads</a>
        <a href="#stocks">Stocks</a>
        <a href="#how">How it works</a>
        <a href="#security">Security</a>
      </nav>
      <Link href="/dashboard" className="lp-btn light sm">Open web app</Link>
    </header>
  );
}
