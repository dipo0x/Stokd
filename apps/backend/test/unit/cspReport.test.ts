/**
 * CSP violation reports from the website: both report formats are read, extension noise is dropped, query strings
 * never reach the logs, and the endpoint takes the browsers' content types.
 */
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';

import { cspReportRoutes, violations } from '../../src/routes/cspReport.js';

describe('violations', () => {
  it('reads the Reporting API format', () => {
    const v = violations([
      {
        type: 'csp-violation',
        body: {
          documentURL: 'https://www.stokdapp.xyz/portfolio?token=secret',
          blockedURL: 'https://evil.example/drain.js?x=1',
          effectiveDirective: 'script-src-elem',
          sourceFile: 'https://www.stokdapp.xyz/_next/static/chunks/a.js',
          lineNumber: 12,
          disposition: 'enforce',
        },
      },
      { type: 'deprecation', body: {} },
    ]);
    expect(v).toEqual([
      {
        document: 'https://www.stokdapp.xyz/portfolio',
        blocked: 'https://evil.example/drain.js',
        directive: 'script-src-elem',
        source: 'https://www.stokdapp.xyz/_next/static/chunks/a.js',
        line: 12,
        disposition: 'enforce',
      },
    ]);
  });

  it('reads the report-uri format, keywords as they are', () => {
    const [v] = violations({ 'csp-report': { 'document-uri': 'https://www.stokdapp.xyz/', 'blocked-uri': 'inline', 'violated-directive': 'script-src' } });
    expect(v).toMatchObject({ document: 'https://www.stokdapp.xyz/', blocked: 'inline', directive: 'script-src' });
  });

  it('ignores anything else', () => {
    expect(violations(null)).toEqual([]);
    expect(violations('nope')).toEqual([]);
    expect(violations({})).toEqual([]);
  });
});

describe('POST /v1/security/csp-report', () => {
  async function server() {
    const lines: { csp?: unknown; msg?: string }[] = [];
    const app = Fastify({
      logger: { level: 'warn', stream: { write: (l: string) => void lines.push(JSON.parse(l)) } },
    });
    await app.register(import('@fastify/rate-limit'), { global: false });
    await app.register(cspReportRoutes);
    return { app, lines };
  }

  it('takes both content types and logs real violations only', async () => {
    const { app, lines } = await server();
    const a = await app.inject({
      method: 'POST',
      url: '/v1/security/csp-report',
      headers: { 'content-type': 'application/reports+json' },
      payload: JSON.stringify([{ type: 'csp-violation', body: { blockedURL: 'https://evil.example/x.js', effectiveDirective: 'script-src' } }]),
    });
    const b = await app.inject({
      method: 'POST',
      url: '/v1/security/csp-report',
      headers: { 'content-type': 'application/csp-report' },
      payload: JSON.stringify({ 'csp-report': { 'blocked-uri': 'chrome-extension://abc/inject.js', 'violated-directive': 'script-src' } }),
    });
    const c = await app.inject({ method: 'POST', url: '/v1/security/csp-report', headers: { 'content-type': 'application/csp-report' }, payload: '{not json' });
    expect([a.statusCode, b.statusCode, c.statusCode]).toEqual([204, 204, 204]);
    const logged = lines.filter((l) => l.msg === 'csp violation on the website');
    expect(logged).toHaveLength(1);
    expect(JSON.stringify(logged[0]!.csp)).toContain('evil.example');
    await app.close();
  });

  it('refuses a large body', async () => {
    const { app } = await server();
    const res = await app.inject({
      method: 'POST',
      url: '/v1/security/csp-report',
      headers: { 'content-type': 'application/csp-report' },
      payload: JSON.stringify({ 'csp-report': { 'blocked-uri': 'x'.repeat(40_000) } }),
    });
    expect(res.statusCode).toBe(413);
    await app.close();
  });
});
