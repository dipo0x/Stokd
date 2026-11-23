/**
 * Just enough of Solana's transaction wire format to check what a phone signed and to assemble one plain
 * transaction from a list of instructions. Pure (no network), so it's unit tested; the phone has the same
 * reader in apps/mobile/src/lib/solanaTx.ts.
 *
 * A transaction is: shortvec(n) + n x 64-byte signatures + message. The message is what gets signed. Its first
 * `numRequiredSignatures` account keys are the signers, in the same order as the signature slots.
 * A versioned (v0) message starts with 0x80; a legacy one starts straight with the 3-byte header.
 */
import { base58 } from '@scure/base';

export type ParsedTx = {
  signatures: Uint8Array[];
  /** The signed bytes. */
  message: Uint8Array;
  version: 'legacy' | 0;
  numRequiredSignatures: number;
  /** The message's own account keys (not those loaded from lookup tables), base58. */
  staticKeys: string[];
};

export function readShortVec(bytes: Uint8Array, at: number): [value: number, next: number] {
  let value = 0;
  for (let shift = 0, i = at; i < bytes.length && shift <= 14; shift += 7, i++) {
    const b = bytes[i]!;
    value |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) return [value, i + 1];
  }
  throw new Error('bad length prefix');
}

export function shortVec(n: number): Uint8Array {
  const out: number[] = [];
  let v = n;
  for (;;) {
    const b = v & 0x7f;
    v >>= 7;
    if (v === 0) {
      out.push(b);
      return Uint8Array.from(out);
    }
    out.push(b | 0x80);
  }
}

const concat = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};

export function parseTransaction(bytes: Uint8Array): ParsedTx {
  const [count, start] = readShortVec(bytes, 0);
  if (count < 1 || count > 16) throw new Error('bad signature count');
  const signatures: Uint8Array[] = [];
  for (let i = 0; i < count; i++) signatures.push(bytes.slice(start + i * 64, start + (i + 1) * 64));
  const message = bytes.slice(start + count * 64);
  if (message.length < 4) throw new Error('truncated transaction');
  const versioned = (message[0]! & 0x80) !== 0;
  if (versioned && (message[0]! & 0x7f) !== 0) throw new Error('unsupported transaction version');
  const h = versioned ? 1 : 0;
  const numRequiredSignatures = message[h]!;
  const [keys, keysAt] = readShortVec(message, h + 3);
  if (keysAt + keys * 32 > message.length) throw new Error('truncated transaction');
  const staticKeys: string[] = [];
  for (let i = 0; i < keys; i++) staticKeys.push(base58.encode(message.slice(keysAt + i * 32, keysAt + (i + 1) * 32)));
  if (numRequiredSignatures !== count || numRequiredSignatures > keys) throw new Error('signature slots do not match the message');
  return { signatures, message, version: versioned ? 0 : 'legacy', numRequiredSignatures, staticKeys };
}

export function serializeTransaction(signatures: Uint8Array[], message: Uint8Array): Uint8Array {
  return concat([shortVec(signatures.length), ...signatures, message]);
}

/** The signature slot `pubkey` must fill, or -1 when it isn't asked to sign. */
export const signerIndex = (tx: ParsedTx, pubkey: string) => tx.staticKeys.slice(0, tx.numRequiredSignatures).indexOf(pubkey);

export const isEmptySignature = (sig: Uint8Array) => sig.every((b) => b === 0);

export type Instruction = {
  programId: string;
  keys: { pubkey: string; isSigner: boolean; isWritable: boolean }[];
  /** Instruction data, hex (Relay's format) or raw bytes. */
  data: string | Uint8Array;
};

const hexBytes = (hex: string) => {
  const h = hex.startsWith('0x') ? hex.slice(2) : hex;
  if (!/^([0-9a-f]{2})*$/i.test(h)) throw new Error('bad instruction data');
  return Uint8Array.from(h.match(/../g) ?? [], (b) => parseInt(b, 16));
};

/**
 * A legacy message from instructions: the fee payer first, then writable signers, read-only signers, writable
 * and read-only others, as the runtime expects. Returns the unsigned transaction (empty signature slots).
 */
export function compileLegacy(feePayer: string, recentBlockhash: string, instructions: Instruction[]): Uint8Array {
  const metas = new Map<string, { signer: boolean; writable: boolean }>();
  const add = (k: string, signer: boolean, writable: boolean) => {
    const m = metas.get(k);
    if (m) {
      m.signer ||= signer;
      m.writable ||= writable;
    } else metas.set(k, { signer, writable });
  };
  add(feePayer, true, true);
  for (const ix of instructions) {
    for (const k of ix.keys) add(k.pubkey, k.isSigner, k.isWritable);
    add(ix.programId, false, false);
  }
  const all = [...metas.entries()];
  const group = (signer: boolean, writable: boolean) => all.filter(([k, m]) => k !== feePayer && m.signer === signer && m.writable === writable).map(([k]) => k);
  const ordered = [feePayer, ...group(true, true), ...group(true, false), ...group(false, true), ...group(false, false)];
  const signers = 1 + group(true, true).length + group(true, false).length;
  const header = Uint8Array.of(signers, group(true, false).length, group(false, false).length);
  const index = new Map(ordered.map((k, i) => [k, i]));
  if (ordered.length > 255) throw new Error('too many accounts');
  const keyBytes = ordered.map((k) => {
    const b = base58.decode(k);
    if (b.length !== 32) throw new Error('bad account key');
    return b;
  });
  const hash = base58.decode(recentBlockhash);
  if (hash.length !== 32) throw new Error('bad blockhash');
  const ixBytes = instructions.map((ix) => {
    const data = typeof ix.data === 'string' ? hexBytes(ix.data) : ix.data;
    return concat([Uint8Array.of(index.get(ix.programId)!), shortVec(ix.keys.length), Uint8Array.from(ix.keys.map((k) => index.get(k.pubkey)!)), shortVec(data.length), data]);
  });
  const message = concat([header, shortVec(ordered.length), ...keyBytes, hash, shortVec(instructions.length), ...ixBytes]);
  return serializeTransaction(Array.from({ length: signers }, () => new Uint8Array(64)), message);
}
