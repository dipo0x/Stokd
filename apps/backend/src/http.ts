import { z } from 'zod';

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
