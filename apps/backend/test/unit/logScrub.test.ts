/**
 * Secrets never reach the logs inside text: an RPC error quoting an Alchemy URL, a database URL with its password,
 * a key in a query string.
 */
import pino from 'pino';
import { describe, expect, it } from 'vitest';

import { scrubbing, scrubDeep, scrubText, secretsFrom } from '../../src/logScrub.js';

const KEY = 'aLcHeMyKeY_0123456789abcdef';
const env = {
  RPC_URL: `https://base-mainnet.g.alchemy.com/v2/${KEY}`,
  DATABASE_URL: 'postgres://stokd_app:Sup3rS3cretDbPassw0rd@ep-x.neon.tech/neondb?sslmode=require',
  RESEND_API_KEY: 're_live_9f8e7d6c5b4a',
  JWT_SECRET: 'j'.repeat(40),
  API_PUBLIC_URL: 'https://api.stokdapp.xyz',
  LOG_LEVEL: 'info',
};

describe('secretsFrom', () => {
  it('takes whole secrets and the secret parts of URLs, never public URLs', () => {
    const s = secretsFrom(env);
    expect(s).toContain(KEY);
    expect(s).toContain('Sup3rS3cretDbPassw0rd');
    expect(s).toContain('re_live_9f8e7d6c5b4a');
    expect(s).toContain('j'.repeat(40));
    expect(s.some((v) => v.includes('stokdapp'))).toBe(false);
    expect(s).not.toContain('info');
  });
});

describe('scrubText', () => {
  const secrets = secretsFrom(env);

  it('removes secrets from the middle of a sentence', () => {
    const msg = `HTTP request failed.\n\nURL: https://base-mainnet.g.alchemy.com/v2/${KEY}\nRequest body: {"method":"eth_blockNumber"}`;
    const out = scrubText(msg, secrets);
    expect(out).not.toContain(KEY);
    expect(out).toContain('eth_blockNumber');
  });

  it('removes key-shaped parts of URLs it was never told about', () => {
    expect(scrubText('https://eth.g.alchemy.com/v2/OtherKey0123456789xyz', [])).toBe('https://eth.g.alchemy.com/v2/[redacted]');
    expect(scrubText('https://x.test/a?apikey=abc123&b=1', [])).toBe('https://x.test/a?apikey=[redacted]&b=1');
    expect(scrubText('redis://default:hunter2hunter2@cache.test:6379', [])).toBe('redis://default:[redacted]@cache.test:6379');
  });

  it('leaves ordinary text alone', () => {
    expect(scrubText('indexer step failed; retrying in 2000ms', secrets)).toBe('indexer step failed; retrying in 2000ms');
  });
});

describe('scrubDeep', () => {
  it('scrubs a serialized error, nested fields included', () => {
    const err = Object.assign(new Error(`connect failed: ${env.DATABASE_URL}`), { details: { url: env.RPC_URL } });
    const out = JSON.stringify(scrubDeep(pino.stdSerializers.err(err), secretsFrom(env)));
    expect(out).not.toContain('Sup3rS3cretDbPassw0rd');
    expect(out).not.toContain(KEY);
    expect(out).toContain('connect failed');
  });
});

describe('a logger with the scrubbing options', () => {
  it('writes no key, from an error or a plain field', () => {
    const lines: string[] = [];
    const log = pino({ ...scrubbing }, { write: (l: string) => void lines.push(l) });
    log.error({ err: new Error('URL: https://base-mainnet.g.alchemy.com/v2/ZZZsecretKey0123456789') }, 'rpc failed');
    log.warn({ target: 'https://api.test/x?api_key=hunter2hunter2' }, 'calling');
    const out = lines.join('');
    expect(out).not.toContain('ZZZsecretKey0123456789');
    expect(out).not.toContain('hunter2hunter2');
    expect(out).toContain('rpc failed');
  });
});
