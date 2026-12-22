import type { FastifyRequest } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { env } from '../../src/env.js';
import { clientIp } from '../../src/clientIp.js';

const req = (ip: string, headers: Record<string, string | string[]> = {}) => ({ ip, headers }) as unknown as FastifyRequest;
const original = env.CLIENT_IP_HEADER;
const setHeader = (v: string | undefined) => ((env as { CLIENT_IP_HEADER?: string }).CLIENT_IP_HEADER = v);

afterEach(() => setHeader(original));

describe('clientIp', () => {
  it('uses req.ip when no header is configured, ignoring anything the client sends', () => {
    setHeader(undefined);
    expect(clientIp(req('10.0.0.1', { 'true-client-ip': '1.2.3.4' }))).toBe('10.0.0.1');
  });

  it('uses the configured header when it holds an IP', () => {
    setHeader('true-client-ip');
    expect(clientIp(req('10.0.0.1', { 'true-client-ip': ' 41.58.0.1 ' }))).toBe('41.58.0.1');
    expect(clientIp(req('10.0.0.1', { 'true-client-ip': '2001:db8::1' }))).toBe('2001:db8::1');
  });

  it('falls back to req.ip when the header is missing, repeated or not an IP', () => {
    setHeader('true-client-ip');
    expect(clientIp(req('10.0.0.1'))).toBe('10.0.0.1');
    expect(clientIp(req('10.0.0.1', { 'true-client-ip': ['1.2.3.4', '5.6.7.8'] }))).toBe('10.0.0.1');
    expect(clientIp(req('10.0.0.1', { 'true-client-ip': '1.2.3.4, 5.6.7.8' }))).toBe('10.0.0.1');
    expect(clientIp(req('10.0.0.1', { 'true-client-ip': '<script>' }))).toBe('10.0.0.1');
  });
});
