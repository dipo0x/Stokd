import { z } from 'zod';

/**
 * Squads have a serial number on chain (1, 2, 3 ...). It is fine for the contract but a poor thing to put in a link
 * people share: it counts your squads, and anyone can walk /squads/1, /2, /3. So links carry a short code instead.
 *
 * The code is the serial number run through a fixed 4-round Feistel shuffle (40 bits) and written as 8 characters of
 * lowercase base 32. It is a one-to-one mapping, so nothing is stored: the number always gives the same code, the
 * code always gives the number back, and consecutive numbers look unrelated. The mapping is not a secret (a link is
 * public by design); it only keeps links short, even and non-sequential. The constants must never change, or every
 * link already shared would stop working.
 */
const ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz'; // no i, l, o, u: nothing to misread when read aloud
const HALF = 20;
const MASK = (1 << HALF) - 1;
const LIMIT = 2n ** 40n;
const ROUND_KEYS = [0x9e3779b1, 0x85ebca6b, 0xc2b2ae35, 0x27d4eb2f] as const;

function round(x: number, key: number): number {
  let h = Math.imul(x ^ key, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h & MASK;
}

function shuffle(n: bigint, keys: readonly number[]): bigint {
  let l = Number((n >> BigInt(HALF)) & BigInt(MASK));
  let r = Number(n & BigInt(MASK));
  for (const k of keys) [l, r] = [r, l ^ round(r, k)];
  return (BigInt(l) << BigInt(HALF)) | BigInt(r);
}

/** The short link code for a squad's serial number, or the number itself in the (unreachable) case it won't fit. */
export function squadCode(squadId: string | bigint): string {
  const id = BigInt(squadId);
  if (id < 0n || id >= LIMIT) return id.toString();
  let n = shuffle(id, ROUND_KEYS);
  let out = '';
  for (let i = 0; i < 8; i++) {
    out = ALPHABET[Number(n & 31n)] + out;
    n >>= 5n;
  }
  return out;
}

/** The serial number behind a code, or null when the text isn't a code. Whether that squad exists is for the database. */
export function squadIdFromCode(code: string): string | null {
  if (code.length !== 8) return null;
  let n = 0n;
  for (const ch of code.toLowerCase()) {
    const v = ALPHABET.indexOf(ch);
    if (v < 0) return null;
    n = (n << 5n) | BigInt(v);
  }
  // Feistel rounds run backwards with the keys reversed: swap halves, undo, swap back.
  const swapped = ((n & BigInt(MASK)) << BigInt(HALF)) | (n >> BigInt(HALF));
  const back = shuffle(swapped, [...ROUND_KEYS].reverse());
  const id = ((back & BigInt(MASK)) << BigInt(HALF)) | (back >> BigInt(HALF));
  return id.toString();
}

/**
 * A squad in a URL: its 8-character code, or (older links and clients) its plain number. Always becomes the number.
 * An eight-character value is always read as a code, and real serial numbers are far shorter than that.
 */
export const squadParam = z
  .string()
  .regex(/^[0-9a-zA-Z]{1,78}$/, 'must be a squad code')
  .transform((v, ctx) => {
    if (v.length === 8) {
      const id = squadIdFromCode(v);
      if (id !== null) return id;
    } else if (/^\d+$/.test(v)) {
      return v;
    }
    ctx.addIssue({ code: 'custom', message: 'must be a squad code' });
    return z.NEVER;
  });
