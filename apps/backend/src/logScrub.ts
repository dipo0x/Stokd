/**
 * Keeps secrets out of logs even when they sit inside text. Redact paths (env.ts, server.ts) only cover fields by
 * name; an error message can quote a secret in a sentence. viem's RPC errors, for one, include the URL they called,
 * and an Alchemy URL carries its API key in the path. Every log line passes through here: any string that
 * contains a secret from the environment, or something shaped like a key in a URL, has it replaced with
 * [redacted].
 */
import pino from 'pino';

const CENSOR = '[redacted]';
/** Variables whose whole value is a secret. */
const SECRET_NAME = /(KEY|SECRET|TOKEN|PASSWORD|PEPPER)$/;
/** Variables that are URLs and may carry a secret in them (a password, a key in the path or the query). */
const URL_NAME = /(_URL|_DSN)$/;
/** URLs that are public by design. */
const PUBLIC = new Set(['APP_URL', 'API_PUBLIC_URL']);
const MIN = 8;

/** The secret parts of a URL: its password, long path segments and query values. */
function urlPieces(value: string): string[] {
  try {
    const u = new URL(value);
    const out = [u.password, ...u.pathname.split('/').filter((p) => p.length >= 16), ...[...u.searchParams.values()].filter((v) => v.length >= MIN)];
    return out.map((p) => decodeURIComponent(p)).filter((p) => p.length >= MIN);
  } catch {
    return [];
  }
}

/** Every secret value in `source`, longest first, so a secret that contains another is replaced whole. */
export function secretsFrom(source: Record<string, string | undefined>): string[] {
  const found = new Set<string>();
  for (const [name, value] of Object.entries(source)) {
    if (!value || PUBLIC.has(name)) continue;
    if (SECRET_NAME.test(name) && value.trim().length >= MIN) found.add(value.trim());
    if (URL_NAME.test(name)) for (const p of urlPieces(value.trim())) found.add(p);
  }
  return [...found].sort((a, b) => b.length - a.length);
}

/** `text` with every secret, and every key-shaped part of a URL, replaced. */
export function scrubText(text: string, secrets: string[]): string {
  let out = text;
  for (const s of secrets) if (out.includes(s)) out = out.split(s).join(CENSOR);
  return out
    .replace(/(\/v[23]\/)[A-Za-z0-9_-]{16,}/g, `$1${CENSOR}`)
    .replace(/([?&](?:api[-_]?key|apikey|key|token|access_token|secret)=)[^&\s"'#]+/gi, `$1${CENSOR}`)
    .replace(/(\/\/[^/\s:@]+:)[^@\s/]+@/g, `$1${CENSOR}@`);
}

/** A copy of `value` with every string in it scrubbed (objects and arrays a few levels deep). */
export function scrubDeep(value: unknown, secrets: string[], depth = 0): unknown {
  if (typeof value === 'string') return scrubText(value, secrets);
  if (depth > 6 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => scrubDeep(v, secrets, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) out[k] = scrubDeep(v, secrets, depth + 1);
  return out;
}

const secrets = secretsFrom(process.env);

type SerializedErr = { [key: string]: unknown; type: string; message: string; stack: string };

/** pino options for every logger: errors serialized as usual, then scrubbed, and every logged object scrubbed. */
export const scrubbing = {
  serializers: { err: (err: Error) => scrubDeep(pino.stdSerializers.err(err), secrets) as SerializedErr },
  formatters: { log: (obj: Record<string, unknown>) => scrubDeep(obj, secrets) as Record<string, unknown> },
};
