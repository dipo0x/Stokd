import './agents.css';

import { Closing, Demo, Faq, Hero, How, Limits, Nav, Prompts, Together } from '@/components/landing/AgentsLanding';
import { AppScreens, BigFooter, BuiltOn, Features, Steps, StockMix } from '@/components/landing/LandingExtras';
import { MarketDemo } from '@/components/landing/MarketDemo';
import { landingData } from '@/lib/landing';

export const revalidate = 30;

export default async function Landing() {
  const d = await landingData();
  return (
    <main className="o" id="top">
      <Nav />
      <Hero />
      <MarketDemo stocks={d.hot} hero />
      <BuiltOn />
      <Features />
      <AppScreens />
      <Demo />
      <StockMix stocks={d.hot} />
      <Together d={d} />
      <Steps stocks={d.hot} />
      <How />
      <Prompts d={d} />
      <Limits />
      <Faq />
      <Closing />
      <BigFooter d={d} />
    </main>
  );
}
