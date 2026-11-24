import { receiptLinks, type ReceiptOrder } from '../receipts';

const base: ReceiptOrder = {
  requestId: `0x${'a1'.repeat(32)}`,
  status: 'success',
  baseTx: `0x${'b2'.repeat(32)}`,
  solanaTx: '5'.repeat(88),
};
const uid = `0x${'c3'.repeat(32)}`;
const kinds = (o: ReceiptOrder, solana?: string | null) => receiptLinks(o, solana).map((l) => l.kind);

describe('receipt links', () => {
  it('shows all four once the receipt is written', () => {
    const links = receiptLinks({ ...base, attestationUid: uid, tokenAccount: 'BuyerAta1111111111111111111111111111111111' });
    expect(links).toEqual([
      { kind: 'paid', url: `https://basescan.org/tx/${base.baseTx}` },
      { kind: 'receipt', url: `https://base.easscan.org/attestation/view/${uid}` },
      { kind: 'delivered', url: `https://solscan.io/tx/${base.solanaTx}` },
      { kind: 'balance', url: 'https://solscan.io/account/BuyerAta1111111111111111111111111111111111' },
    ]);
  });

  it('says the receipt is pending until it exists, and falls back to the buyer address for the balance', () => {
    expect(kinds({ ...base, attestationUid: null }, '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM')).toEqual(['paid', 'receiptPending', 'delivered', 'balance']);
    expect(kinds({ ...base, status: 'pending', solanaTx: null })).toEqual(['paid', 'receiptPending']);
  });

  it('promises no receipt for a refund and links nothing malformed', () => {
    expect(kinds({ ...base, status: 'refund' })).toEqual(['paid']);
    expect(kinds({ ...base, baseTx: 'nope', attestationUid: 'pending', solanaTx: 'x' }, 'not an address')).toEqual(['receiptPending']);
  });

  it('uses the Jupiter swap as the delivery of an Ondo order', () => {
    const links = receiptLinks({ ...base, route: 'ondo', jupiter: { signature: '4'.repeat(88) } });
    expect(links.find((l) => l.kind === 'delivered')?.url).toBe(`https://solscan.io/tx/${'4'.repeat(88)}`);
  });
});
