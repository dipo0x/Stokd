import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { clientIp } from './clientIp.js';

/** Thrown from handlers; the server's error handler turns it into a JSON response. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export function parse<S extends z.ZodType>(schema: S, value: unknown): z.infer<S> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new HttpError(400, 'invalid_request', z.prettifyError(result.error), z.treeifyError(result.error));
  }
  return result.data;
}

export const uintString = z.string().regex(/^\d{1,78}$/, 'must be a non-negative integer');
export const addressParam = z
  .string()
  .regex(/^0x[0-9a-fA-F]{40}$/, 'must be a 0x address')
  .transform((v) => v.toLowerCase());
export const HANDLE = /^[a-z0-9_]{3,15}$/;
export const handleParam = z
  .string()
  .transform((v) => v.toLowerCase().replace(/^@/, ''))
  .pipe(z.string().regex(HANDLE, 'handles are 3 to 15 characters: a-z, 0-9 and _'));
export const limitParam = z.coerce.number().int().min(1).max(100).default(30);

/** An Ethereum address, lowercased: for anything user-supplied that should only ever be an address. */
export const addressString = z
  .string()
  .regex(/^0x[0-9a-fA-F]{40}$/, 'must be a 0x address')
  .transform((v) => v.toLowerCase());

const limitKeys = new WeakMap<FastifyRequest, string>();

/**
 * A rate limit keyed by something other than the caller's IP (an email, a signed-in wallet), so spreading
 * requests over many IPs doesn't help. Shares the rate-limit plugin's store (Redis when configured).
 * `hit` counts one try and throws 429 once the limit is passed; `exceeded` only looks.
 */
export function keyedLimit(app: FastifyInstance, name: string, opts: { max: number; timeWindow: string | number }, message?: string) {
  const check = app.createRateLimit({
    max: opts.max,
    timeWindow: opts.timeWindow,
    keyGenerator: (req) => `kl:${name}:${limitKeys.get(req) ?? clientIp(req)}`,
  });
  const run = async (req: FastifyRequest, key: string, increment: boolean) => {
    limitKeys.set(req, key);
    const r = await check(req, { increment });
    return !r.isAllowed && (increment ? r.isExceeded : r.remaining <= 0);
  };
  const fail = (seconds?: number) =>
    new HttpError(429, 'rate_limited', message ?? `Too many tries. Wait ${Math.max(1, seconds ?? 60)} seconds and try again.`);
  return {
    async hit(req: FastifyRequest, key: string) {
      if (await run(req, key, true)) throw fail();
    },
    async exceeded(req: FastifyRequest, key: string) {
      return run(req, key, false);
    },
  };
}

/**
 * A ceiling on model calls across every account, per day. The per-wallet caps stop one account; a new wallet
 * is free to make, so without this a script minting wallets could run the model bill as high as it liked.
 * Both Ask Stokd and the squad chat draw from the same budget (same name, so the same counter).
 */
export const modelBudget = (app: FastifyInstance) =>
  keyedLimit(app, 'model-day', { max: 4_000, timeWindow: '1 day' }, 'Stokd has answered a lot today. Try again tomorrow.');

/** Page size for lists that used to return everything: the old behaviour up to 100 rows, never more. */
export const pageLimit = z.coerce.number().int().min(1).max(100).default(100);

/** An opaque keyset cursor: the last row's sort key, as base64url JSON. */
export const encodeCursor = (parts: (string | number | boolean)[]) => Buffer.from(JSON.stringify(parts)).toString('base64url');

/** Reads a cursor made by `encodeCursor`, checked against `shape`; 400 when it was tampered with. */
export function decodeCursor<S extends z.ZodType>(shape: S, raw: string | undefined): z.infer<S> | undefined {
  if (raw === undefined) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
  } catch {
    throw new HttpError(400, 'invalid_request', 'Bad cursor');
  }
  const result = shape.safeParse(value);
  if (!result.success) throw new HttpError(400, 'invalid_request', 'Bad cursor');
  return result.data;
}

export const cursorParam = z.string().max(400).optional();
export const isoTime = z.string().datetime({ offset: true });
export const uintDigits = z.string().regex(/^\d{1,78}$/);
