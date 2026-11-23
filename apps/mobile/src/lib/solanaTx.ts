/**
 * Signing a Solana transaction with the key made from this wallet's 12 words (wallet.ts), with no Solana SDK.
 *
 * A transaction is: shortvec(n) + n x 64-byte signature slots + message. The message is what gets signed; its
 * first `numRequiredSignatures` account keys are the signers, in slot order. A versioned (v0) message starts
 * with 0x80. Jupiter's RFQ (JupiterZ) orders have two signers: the market maker who pays the fees (signs later,
 * at Jupiter) and this wallet, so the signature must land in this wallet's own slot, never slot 0 by habit.
 * The backend reads the same format (apps/backend/src/equivalents/solanaTx.ts).
 */
import { ed25519 } from '@noble/curves/ed25519';
import { base58, base64 } from '@scure/base';

export type ParsedTx = {
  signatures: Uint8Array[];
  message: Uint8Array;
  version: 'legacy' | 0;
  numRequiredSignatures: number;
  /** The message's own account keys (not lookup-table ones), base58. */
  staticKeys: string[];
};

export class SolanaTxError extends Error {}

function readShortVec(bytes: Uint8Array, at: number): [number, number] {
  let value = 0;
  for (let shift = 0, i = at; i < bytes.length && shift <= 14; shift += 7, i++) {
    const b = bytes[i]!;
    value |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) return [value, i + 1];
  }
  throw new SolanaTxError('bad length prefix');
}

function shortVec(n: number): Uint8Array {
  const out: number[] = [];
  for (let v = n; ; ) {
    const b = v & 0x7f;
    v >>= 7;
    if (v === 0) {
      out.push(b);
      return Uint8Array.from(out);
    }
    out.push(b | 0x80);
  }
}

export function parseTransaction(bytes: Uint8Array): ParsedTx {
  const [count, start] = readShortVec(bytes, 0);
  if (count < 1 || count > 16) throw new SolanaTxError('bad signature count');
  const signatures: Uint8Array[] = [];
  for (let i = 0; i < count; i++) signatures.push(bytes.slice(start + i * 64, start + (i + 1) * 64));
  const message = bytes.slice(start + count * 64);
  if (message.length < 4) throw new SolanaTxError('truncated transaction');
  const versioned = (message[0]! & 0x80) !== 0;
  if (versioned && (message[0]! & 0x7f) !== 0) throw new SolanaTxError('unsupported transaction version');
  const h = versioned ? 1 : 0;
  const numRequiredSignatures = message[h]!;
  const [keys, keysAt] = readShortVec(message, h + 3);
  if (keysAt + keys * 32 > message.length) throw new SolanaTxError('truncated transaction');
  const staticKeys: string[] = [];
  for (let i = 0; i < keys; i++) staticKeys.push(base58.encode(message.slice(keysAt + i * 32, keysAt + (i + 1) * 32)));
  if (numRequiredSignatures !== count || numRequiredSignatures > keys) throw new SolanaTxError('signature slots do not match the message');
  return { signatures, message, version: versioned ? 0 : 'legacy', numRequiredSignatures, staticKeys };
}

export function serializeTransaction(signatures: Uint8Array[], message: Uint8Array): Uint8Array {
  const out = new Uint8Array(shortVec(signatures.length).length + signatures.length * 64 + message.length);
  const prefix = shortVec(signatures.length);
  out.set(prefix, 0);
  signatures.forEach((s, i) => out.set(s, prefix.length + i * 64));
  out.set(message, prefix.length + signatures.length * 64);
  return out;
}

/** The slot `pubkey` signs in, or -1 when the transaction doesn't ask it to sign. */
export const signerIndex = (tx: ParsedTx, pubkey: string) => tx.staticKeys.slice(0, tx.numRequiredSignatures).indexOf(pubkey);

/**
 * Signs `unsignedBase64` with `secret` (32-byte ed25519 seed) in the slot of its public key, leaving every other
 * slot (the market maker's) as it was. Throws if the transaction doesn't ask this key to sign.
 */
export function signTransaction(unsignedBase64: string, secret: Uint8Array): string {
  const pubkey = base58.encode(ed25519.getPublicKey(secret));
  const tx = parseTransaction(base64.decode(unsignedBase64));
  const i = signerIndex(tx, pubkey);
  if (i < 0) throw new SolanaTxError('This transaction isn’t for this wallet');
  const signatures: Uint8Array[] = tx.signatures.map((s) => s.slice());
  signatures[i] = ed25519.sign(tx.message, secret);
  return base64.encode(serializeTransaction(signatures, tx.message));
}
