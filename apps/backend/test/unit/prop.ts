/**
 * A tiny, seeded property-test runner (fast-check could not be installed here). Deterministic: the same seed
 * gives the same cases, and a failure reports the seed and run number so it can be replayed.
 */

export type Rng = {
  /** Uniform in [0, 1). */
  next(): number;
  int(min: number, max: number): number;
  /** Uniform bigint in [0, 2^bits). */
  bits(bits: number): bigint;
  /** Mostly small values, sometimes huge, sometimes on a boundary. */
  amount(maxBits?: number): bigint;
  pick<T>(items: readonly T[]): T;
};

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function rng(seed: number): Rng {
  const next = mulberry32(seed);
  const r: Rng = {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    bits(bits) {
      let v = 0n;
      for (let i = 0; i < bits; i += 32) v = (v << 32n) | BigInt(Math.floor(next() * 2 ** 32));
      return v & ((1n << BigInt(bits)) - 1n);
    },
    amount(maxBits = 256) {
      const roll = next();
      if (roll < 0.1) return r.pick([0n, 1n, 4_999n, 5_000n, 9_999n, 10_000n, 999_999n, 1_000_000n, 1_005_000n, (1n << BigInt(maxBits)) - 1n]);
      if (roll < 0.6) return r.bits(r.int(1, 40));
      return r.bits(r.int(1, maxBits));
    },
    pick: (items) => items[Math.floor(next() * items.length)]!,
  };
  return r;
}

/** Runs `check` `runs` times with a fresh case each time; throws with the seed and run on the first failure. */
export function forAll(runs: number, check: (r: Rng, run: number) => void, seed = 20261118) {
  const r = rng(seed);
  for (let run = 0; run < runs; run++) {
    try {
      check(r, run);
    } catch (err) {
      throw new Error(`property failed (seed ${seed}, run ${run}): ${(err as Error).message}`, { cause: err });
    }
  }
}
