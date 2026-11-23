/**
 * The public links behind an order bought off Base (paid on Base, delivered on Solana): the payment on Basescan,
 * the receipt Stokd writes on Base (base.easscan.org), the delivery on Solscan, and the buyer's balance there.
 */
import type { XOrder } from './api';

export type ReceiptOrder = Pick<XOrder, 'requestId' | 'baseTx' | 'solanaTx'> &
  Partial<Pick<XOrder, 'attestationUid' | 'attestationUrl' | 'tokenAccount' | 'route' | 'jupiter'>> & {
    /** pending | success | failure | refund */
    status: string;
  };

export type ReceiptLink = { kind: 'paid' | 'receipt' | 'delivered' | 'balance'; url: string } | { kind: 'receiptPending'; url: null };

const HASH = /^0x[0-9a-fA-F]{64}$/;
const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const SOLANA_SIG = /^[1-9A-HJ-NP-Za-km-z]{64,90}$/;

/** The Solana transaction that delivered the stock: Relay's fill, or the Jupiter swap for an Ondo order. */
export const deliveryTx = (o: ReceiptOrder) => (o.route === 'ondo' ? (o.jupiter?.signature ?? null) : o.solanaTx);

/**
 * Up to four links, in order. A link appears only when its transaction or account is known; the receipt shows as
 * pending while Stokd hasn't written it yet (refunded or failed orders get no receipt at all).
 */
export function receiptLinks(o: ReceiptOrder, solana?: string | null): ReceiptLink[] {
  const out: ReceiptLink[] = [];
  if (o.baseTx && HASH.test(o.baseTx)) out.push({ kind: 'paid', url: `https://basescan.org/tx/${o.baseTx}` });
  const uid = o.attestationUid && HASH.test(o.attestationUid) ? o.attestationUid : null;
  if (uid) out.push({ kind: 'receipt', url: `https://base.easscan.org/attestation/view/${uid}` });
  else if (o.status === 'pending' || o.status === 'success') out.push({ kind: 'receiptPending', url: null });
  const sig = deliveryTx(o);
  if (o.status === 'success' && sig && SOLANA_SIG.test(sig)) out.push({ kind: 'delivered', url: `https://solscan.io/tx/${sig}` });
  // The token account the delivery went to when the server has read it; else the buyer's Solana address.
  const account = [o.tokenAccount, solana].find((a): a is string => !!a && SOLANA_ADDRESS.test(a));
  if (o.status === 'success' && account) out.push({ kind: 'balance', url: `https://solscan.io/account/${account}` });
  return out;
}
