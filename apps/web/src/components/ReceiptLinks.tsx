'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useT, type Key } from '@/lib/i18n';
import { receiptLinks, type ReceiptLink, type ReceiptOrder } from '@/lib/receipts';
import { SIcon, type StockIconName } from './stock/icons';
import './receipts.css';

const LABEL: Record<ReceiptLink['kind'], Key> = {
  paid: 'receipt.paid',
  receipt: 'receipt.onBase',
  receiptPending: 'receipt.pending',
  delivered: 'receipt.delivered',
  balance: 'receipt.balance',
};
const ICON: Record<ReceiptLink['kind'], StockIconName> = { paid: 'up', receipt: 'check', receiptPending: 'bolt', delivered: 'down', balance: 'wallet' };

/**
 * The public record of an order bought off Base: payment and receipt on Base, delivery and balance on Solana,
 * with one line on who is trusted for what. With `follow`, it checks back for the receipt until Stokd writes it.
 */
export function ReceiptLinks({ order, solana, follow }: { order: ReceiptOrder; solana?: string | null; follow?: boolean }) {
  const t = useT();
  const [latest, setLatest] = useState<ReceiptOrder>(order);
  useEffect(() => setLatest((l) => ({ ...l, ...order })), [order]);

  const waiting = follow && !latest.attestationUid && (latest.status === 'pending' || latest.status === 'success');
  useEffect(() => {
    if (!waiting) return;
    let tries = 0;
    const timer = setInterval(async () => {
      // About ten minutes at most: a receipt is written within a minute or two of delivery.
      if (++tries > 60) return clearInterval(timer);
      const o = (await api.xorders().catch(() => [])).find((x) => x.requestId === order.requestId);
      if (o) setLatest((l) => ({ ...l, ...o }));
    }, 10_000);
    return () => clearInterval(timer);
  }, [waiting, order.requestId]);

  const links = receiptLinks(latest, solana);
  if (!links.length) return null;
  return (
    <div className="rc">
      {links.map((l) =>
        l.url ? (
          <a key={l.kind} className="rc-row" href={l.url} target="_blank" rel="noreferrer">
            <SIcon name={ICON[l.kind]} size={15} />
            <span className="rc-l">{t(LABEL[l.kind])}</span>
            <span className="rc-go"><SIcon name="external" size={13} /></span>
          </a>
        ) : (
          <div key={l.kind} className="rc-row quiet">
            <SIcon name={ICON[l.kind]} size={15} />
            <span className="rc-l">{t(LABEL[l.kind])}</span>
          </div>
        ),
      )}
      <div className="rc-trust">{t('receipt.trust')}</div>
    </div>
  );
}
