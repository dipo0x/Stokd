import { NotifyMe } from '@/features/money/NotifyMe';
import { useT } from '@/lib/i18n';

export default function Card() {
  const t = useT();
  return (
    <NotifyMe
      title={t('money.card.title')}
      icon="card"
      from="#FF9A4D"
      to="#D4561A"
      headline={t('money.card.headline')}
      body={t('money.card.body')}
      storageKey="stokd.notify.card"
    />
  );
}
