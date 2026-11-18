import type { FastifyInstance, FastifyRequest } from 'fastify';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { decodeCursor, encodeCursor, HttpError, isoTime, keyedLimit, uintDigits } from '../../src/http.js';
import { forAll } from './prop.js';

const shape = z.tuple([z.boolean(), isoTime, uintDigits]);

function badCursor(raw: string) {
  try {
    decodeCursor(shape, raw);
  } catch (err) {
    return err instanceof HttpError && err.status === 400 && err.code === 'invalid_request';
  }
  return false;
}

describe('cursors', () => {
  it('round-trips', () => {
    const parts: [boolean, string, string] = [false, '2026-11-18T10:00:00.000Z', '123456789012345678901234567890'];
    expect(decodeCursor(shape, encodeCursor(parts))).toEqual(parts);
  });

  it('is absent when no cursor was given', () => {
    expect(decodeCursor(shape, undefined)).toBeUndefined();
  });

  it('answers 400 for anything tampered with', () => {
    const good = encodeCursor([true, '2026-11-18T10:00:00.000Z', '7']);
    expect(badCursor('!!!')).toBe(true); // not base64url JSON
    expect(badCursor(Buffer.from('{"a":1}').toString('base64url'))).toBe(true); // wrong shape
    expect(badCursor(encodeCursor([true, 'yesterday', '7']))).toBe(true); // not a time
    expect(badCursor(encodeCursor([true, '2026-11-18T10:00:00.000Z', '-7']))).toBe(true); // not a uint
    expect(badCursor(encodeCursor([true, '2026-11-18T10:00:00.000Z', "7' or 1=1"]))).toBe(true);
    expect(badCursor(encodeCursor([true, '2026-11-18T10:00:00.000Z']))).toBe(true); // too short
    expect(badCursor(good.slice(0, -3))).toBe(true); // truncated
  });

  it('property: every single-character change either fails with 400 or still decodes to a valid cursor', () => {
    const good = encodeCursor([false, '2026-11-18T10:00:00.000Z', '42']);
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    forAll(1000, (r) => {
      const i = r.int(0, good.length - 1);
      const tampered = good.slice(0, i) + r.pick([...alphabet]) + good.slice(i + 1);
      let decoded: unknown;
      try {
        decoded = decodeCursor(shape, tampered);
      } catch (err) {
        expect(err).toBeInstanceOf(HttpError);
        expect((err as HttpError).status).toBe(400);
        return;
      }
      expect(shape.safeParse(decoded).success).toBe(true);
    });
  });
});

/** A stand-in for the rate-limit plugin's createRateLimit: counts per generated key, in memory. */
function fakeApp() {
  const counts = new Map<string, number>();
  const keys: string[] = [];
  const app = {
    createRateLimit(opts: { max: number; keyGenerator: (req: FastifyRequest) => string }) {
      return async (req: FastifyRequest, call?: { increment?: boolean }) => {
        const key = opts.keyGenerator(req);
        keys.push(key);
        const current = (counts.get(key) ?? 0) + (call?.increment === false ? 0 : 1);
        counts.set(key, current);
        return { isAllowed: false, key, max: opts.max, remaining: Math.max(0, opts.max - current), isExceeded: current > opts.max };
      };
    },
  };
  return { app: app as unknown as FastifyInstance, keys, counts };
}
const req = (ip = '203.0.113.9') => ({ ip }) as FastifyRequest;

describe('keyedLimit', () => {
  it('keys by name and the given key, not the IP', async () => {
    const { app, keys } = fakeApp();
    const l = keyedLimit(app, 'email-send', { max: 3, timeWindow: '1 hour' });
    await l.hit(req('198.51.100.1'), 'a@example.com');
    await l.hit(req('198.51.100.2'), 'a@example.com');
    expect(keys).toEqual(['kl:email-send:a@example.com', 'kl:email-send:a@example.com']);
  });

  it('separate names never share a counter', async () => {
    const { app, keys } = fakeApp();
    await keyedLimit(app, 'ask-min', { max: 1, timeWindow: 1000 }).hit(req(), '0xabc');
    await keyedLimit(app, 'ask-day', { max: 1, timeWindow: 1000 }).hit(req(), '0xabc');
    expect(new Set(keys).size).toBe(2);
  });

  it('allows max hits, then throws 429 whatever IP the caller moves to', async () => {
    const { app } = fakeApp();
    const l = keyedLimit(app, 'statement', { max: 2, timeWindow: '1 hour' }, 'Slow down');
    await l.hit(req('1.1.1.1'), '0xabc');
    await l.hit(req('2.2.2.2'), '0xabc');
    const err = await l.hit(req('3.3.3.3'), '0xabc').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HttpError);
    expect((err as HttpError).status).toBe(429);
    expect((err as HttpError).message).toBe('Slow down');
    // Another key is untouched.
    await expect(l.hit(req('3.3.3.3'), '0xdef')).resolves.toBeUndefined();
  });

  it('exceeded() looks without counting, and turns true once the limit is used up', async () => {
    const { app, counts } = fakeApp();
    const l = keyedLimit(app, 'email-fail', { max: 2, timeWindow: '1 hour' });
    expect(await l.exceeded(req(), 'b@example.com')).toBe(false);
    expect(await l.exceeded(req(), 'b@example.com')).toBe(false);
    expect(counts.get('kl:email-fail:b@example.com')).toBe(0);
    await l.hit(req(), 'b@example.com');
    expect(await l.exceeded(req(), 'b@example.com')).toBe(false);
    await l.hit(req(), 'b@example.com');
    expect(await l.exceeded(req(), 'b@example.com')).toBe(true);
  });

  it('one request can be checked against two keys in a row', async () => {
    const { app, keys } = fakeApp();
    const l = keyedLimit(app, 'x', { max: 5, timeWindow: 1000 });
    const r = req();
    await l.hit(r, 'first');
    await l.hit(r, 'second');
    expect(keys).toEqual(['kl:x:first', 'kl:x:second']);
  });
});
