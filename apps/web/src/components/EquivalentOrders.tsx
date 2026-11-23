'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';

import { Icon } from '@/components/Icon';
import { ReceiptLinks } from '@/components/ReceiptLinks';
import { api, type EquivalentOrder } from '@/lib/api';
import { usdc } from '@/lib/format';
import { useI18n, type Key } from '@/lib/i18n';
import './equivalent-orders.css';

/** Issuers' own names: proper nouns, the same in every language. */
const ISSUER: Record<string, string> = { ondo: 'Ondo', backpack: 'Backpack', xstocks: 'xStocks' };

type Plain = 'done' | 'moving' | 'phone' | 'failed' | 'returned';
const PLAIN: Record<Plain, { key: Key; icon: string }> = {
  done: { key: 'activity.orders.done', icon: 'check' },
  moving: { key: 'activity.orders.moving', icon: 'refresh' },
  phone: { key: 'activity.orders.phone', icon: 'refresh' },
  failed: { key: 'activity.orders.failed', icon: 'close' },
  returned: { key: 'activity.orders.returned', icon: 'refund' },
};

/** Where an order stands, in one word: Ondo orders by their stage, one-step Relay orders by Relay's status. */
function plainStatus(o: Pick<EquivalentOrder, 'stage' | 'status' | 'needsPhone'>): Plain {
  if (o.needsPhone || o.stage === 'awaiting_signature') return 'phone';
  if (o.stage === 'done' || (o.stage == null && o.status === 'success')) return 'done';
  if (o.stage === 'returned' || o.status === 'refund') return 'returned';
  if (o.stage === 'failed' || o.status === 'failure') return 'failed';
  return 'moving';
}

/**
 * Orders bought as another issuer's token on Solana, each opening to its public record (payment and receipt on
 * Base, delivery on Solana). Shows nothing when there are none or the list can't be read.
 */
export function EquivalentOrders() {
  const { locale, t } = useI18n();
  const q = useQuery({ queryKey: ['equivalent-orders'], queryFn: () => api.equivalentOrders(), refetchInterval: 30_000 });
  const [open, setOpen] = useState<string | null>(null);
  const orders = q.data;
  if (!orders?.length) return null;
  return (
    <section className="act-day">
      <h3>{t('activity.orders.title')}</h3>
      <div className="card flat">
        {orders.map((o) => {
          const plain = plainStatus(o);
          const expanded = open === o.requestId;
          return (
            <div key={o.requestId} className="eqo">
              <button className="row act-row eqo-row" aria-expanded={expanded} title={t('activity.orders.show')} onClick={() => setOpen(expanded ? null : o.requestId)}>
                <div className={`act-ico eqo-${plain}`}><Icon name={PLAIN[plain].icon} size={17} /></div>
                <div className="col">
                  <div className="t">
                    {o.symbol}
                    {plain !== 'done' && <span className="pill act-pill">{t(PLAIN[plain].key)}</span>}
                  </div>
                  <div className="s">{ISSUER[o.issuer] ?? o.issuer} · {new Date(o.createdAt).toLocaleDateString(locale, { month: 'short', day: 'numeric', year: 'numeric' })}</div>
                </div>
                <div className="right">
                  <div className={`t num${plain === 'returned' ? ' mute' : ''}`}>{usdc(o.amountIn)}</div>
                  {plain === 'done' && <div className="s">{t(PLAIN.done.key)}</div>}
                </div>
              </button>
              {expanded && (
                <div className="eqo-detail">
                  {plain === 'phone' && <p className="eqo-note">{t('activity.orders.approve')}</p>}
                  <ReceiptLinks order={{ ...o, jupiter: o.route === 'ondo' && o.solanaTx ? { signature: o.solanaTx } : null }} solana={o.recipient} />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
