import './landing.css';

import { Counters } from '@/components/landing/Counters';
import { Hero } from '@/components/landing/Hero';
import { Nav } from '@/components/landing/Nav';
import { Closing, Footer, How, Invite, Rails, Security, Squads, Stocks } from '@/components/landing/Sections';
import { Ticker } from '@/components/landing/Ticker';
import { landingData } from '@/lib/landing';

export const revalidate = 30;

export default async function Landing() {
  const d = await landingData();
  const counters = [
    { label: 'tokenized stocks listed on Base', value: d.listed },
    { label: 'tradable now, with a live USDC pool', value: d.tradable },
    { label: d.chain.testnet ? 'squads filling on the test network' : 'squads filling on Base', value: d.squads.length },
    { label: 'seats open, waiting for a buyer', value: d.seatsOpen },
  ];
  return (
    <main className="lp">
      <Nav />
      <Ticker stocks={d.hot} />
      <Hero stocks={d.hot} squads={d.squads} testnet={d.chain.testnet} />
      <Counters
        items={counters}
        source={d.ok ? 'Read live from the Stokd API and Base' : 'The API is unreachable right now'}
        note={d.ok ? 'Prices from Coinbase and Chainlink feeds. Squads and seats read from the squad contract.' : 'These numbers will fill in once the API is back.'}
      />
      <Squads squads={d.squads} testnet={d.chain.testnet} />
      <Stocks stocks={d.hot} listed={d.listed} />
      <How />
      <Security chainId={d.chain.id} squad={d.chain.squad} stocks={d.hot} squads={d.squads} />
      <Rails tradable={d.tradable} />
      <Invite squad={d.squads[0] ?? null} />
      <Closing />
      <Footer chainId={d.chain.id} squad={d.chain.squad} />
    </main>
  );
}
