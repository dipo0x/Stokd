import { NotifyMe } from '@/features/money/NotifyMe';
import { useT } from '@/lib/i18n';

export default function Bank() {
  const t = useT();
  return (
    <NotifyMe
      title={t('money.bank.title')}
      icon="bank"
      from="#34C77B"
      to="#0E7A4B"
      headline={t('money.bank.headline')}
      body={t('money.bank.body')}
      storageKey="stokd.notify.bank"
    />
  );
}
