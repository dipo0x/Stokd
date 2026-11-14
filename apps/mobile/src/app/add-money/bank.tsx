import { NotifyMe } from '@/features/money/NotifyMe';

export default function Bank() {
  return (
    <NotifyMe
      title="Bank transfer"
      icon="bank"
      from="#34C77B"
      to="#0E7A4B"
      headline="Naira to USDC, straight from your bank"
      body="Pay by bank transfer and USDC lands in your Stokd wallet. This route isn’t switched on in this build yet."
      storageKey="stokd.notify.bank"
    />
  );
}
