import { ed25519 } from '@noble/curves/ed25519';
import { hmac } from '@noble/hashes/hmac';
import { sha512 } from '@noble/hashes/sha2';
import { base58, base64 } from '@scure/base';
import { mnemonicToSeedSync } from '@scure/bip39';

import { parseTransaction, serializeTransaction, signerIndex, signTransaction, SolanaTxError } from '../solanaTx';
import fixtures from './fixtures/jupiter-orders.json';

/** The Solana key wallet.ts makes from 12 words: SLIP-10 ed25519 on m/44'/501'/0'/0'. */
function solanaSecret(phrase: string) {
  let I = hmac(sha512, new TextEncoder().encode('ed25519 seed'), mnemonicToSeedSync(phrase));
  for (const index of [44, 501, 0, 0]) {
    const data = new Uint8Array(37);
    data.set(I.slice(0, 32), 1);
    new DataView(data.buffer).setUint32(33, (index | 0x80000000) >>> 0);
    I = hmac(sha512, I.slice(32), data);
  }
  return I.slice(0, 32);
}

// The public test phrase (never holds funds). Phantom and Solflare show the same address for it.
const SECRET = solanaSecret('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about');
const ME = base58.encode(ed25519.getPublicKey(SECRET));

/** A real captured transaction with its taker's key swapped for the test wallet's, so the test key may sign it. */
function forTestWallet(b64: string, taker: string) {
  const tx = parseTransaction(base64.decode(b64));
  const i = signerIndex(tx, taker);
  expect(i).toBeGreaterThanOrEqual(0);
  const message = tx.message.slice();
  const at = Buffer.from(message).indexOf(Buffer.from(base58.decode(taker)));
  message.set(base58.decode(ME), at);
  return { b64: base64.encode(serializeTransaction(tx.signatures, message)), index: i };
}

describe('signing a Solana transaction with the wallet’s own key', () => {
  it('derives the well-known address for the test phrase', () => {
    expect(ME).toBe('HAgk14JpMQLgt6rVgv7cBQFJWFto5Dqxi472uT3DKpqk');
  });

  for (const f of fixtures.orders) {
    describe(f.label, () => {
      it('parses the real transaction and finds the taker’s slot', () => {
        const tx = parseTransaction(base64.decode(f.transaction));
        expect(tx.version).toBe(0);
        expect(tx.numRequiredSignatures).toBe(f.signers);
        expect(signerIndex(tx, f.taker)).toBe(f.takerIndex);
        expect(base64.encode(serializeTransaction(tx.signatures, tx.message))).toBe(f.transaction);
      });

      it('puts the signature in the taker’s slot, leaves every other slot and the message untouched, and verifies', () => {
        const { b64, index } = forTestWallet(f.transaction, f.taker);
        const before = parseTransaction(base64.decode(b64));
        const after = parseTransaction(base64.decode(signTransaction(b64, SECRET)));
        expect(Buffer.from(after.message)).toEqual(Buffer.from(before.message));
        after.signatures.forEach((sig, i) => {
          if (i === index) expect(ed25519.verify(sig, after.message, base58.decode(ME))).toBe(true);
          else expect(Buffer.from(sig)).toEqual(Buffer.from(before.signatures[i]!));
        });
      });

      it('refuses a transaction that doesn’t ask this wallet to sign', () => {
        expect(() => signTransaction(f.transaction, SECRET)).toThrow(SolanaTxError);
      });
    });
  }

  it('refuses garbage', () => {
    expect(() => signTransaction(base64.encode(new Uint8Array([1, 2, 3])), SECRET)).toThrow();
  });
});
