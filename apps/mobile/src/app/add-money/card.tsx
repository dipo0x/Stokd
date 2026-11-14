import { NotifyMe } from '@/features/money/NotifyMe';

export default function Card() {
  return (
    <NotifyMe
      title="Debit card"
      icon="card"
      from="#FF9A4D"
      to="#D4561A"
      headline="Top up with a card"
      body="Card top-ups in your local currency aren’t switched on in this build yet."
      storageKey="stokd.notify.card"
    />
  );
}
