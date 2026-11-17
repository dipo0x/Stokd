import './landing.css';

import { Hero } from '@/components/landing/Hero';
import { Footer, HotStocks, How, OpenSquads } from '@/components/landing/Sections';
import { Ticker } from '@/components/landing/Ticker';
import { landingData } from '@/lib/landing';

export const revalidate = 30;

export default async function Landing() {
  const d = await landingData();
  return (
    <main className="lp">
      <Ticker stocks={d.hot} />
      <nav className="lp-nav">
        <span className="lp-brand"><i />Stokd</span>
        <a href="/dashboard" className="lp-btn dark sm">Open web app</a>
      </nav>
      <Hero stocks={d.hot} squads={d.squads} />
      <OpenSquads squads={d.squads} />
      <HotStocks stocks={d.hot} />
      <How />
      <Footer />
    </main>
  );
}
