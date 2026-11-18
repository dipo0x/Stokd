import '../../landing.css';

import Link from 'next/link';
import { notFound } from 'next/navigation';

import { dollarsFromUnits, left, squadById, tickerOf } from '@/lib/landing';
import { Mark } from '@/components/Mark';

export const revalidate = 15;

export default async function SquadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const d = await squadById(id);
  if (!d) notFound();
  const q = d.squad;
  const t = tickerOf(q.stock.symbol);
  return (
    <main className="lp">
      <nav className="lp-nav"><Link href="/" className="lp-brand"><Mark />Stokd</Link></nav>
      <section className="lp-invite">
        <div className="lp-kicker"><i />SQUAD INVITE</div>
        <h1>{t} squad</h1>
        <p>{q.stock.name ?? t}. {dollarsFromUnits(q.seatPrice)} a seat, {q.seatsTaken} of {q.seats} filled.</p>
        <div className="lp-bar big"><i style={{ width: `${Math.max(4, (q.seatsTaken / q.seats) * 100)}%` }} /></div>
        <div className="lp-meta">
          <span>{q.status === 'open' ? left(q.deadline) : q.status}</span>
          <span>{q.seatsLeft} seat{q.seatsLeft === 1 ? '' : 's'} left</span>
        </div>
        <div className="lp-cta">
          <Link href="/dashboard" className="lp-btn dark">Join on web</Link>
          <span className="lp-btn ghost">iOS app: coming soon</span>
        </div>
        <small className="lp-fine">Tokenized stocks track a company’s price. They give no ownership or voting rights. Not investment advice.</small>
      </section>
    </main>
  );
}
