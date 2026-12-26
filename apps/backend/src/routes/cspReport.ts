/**
 * Where browsers report Content-Security-Policy violations on the website (apps/web/src/proxy.ts sends them here,
 * both as the old report-uri and the Reporting API's report-to). A script the policy blocked is how a tampered
 * page or a malicious dependency shows itself (the Bybit theft ran through injected JavaScript), so every report
 * is logged as a warning for the logs and alerting to pick up.
 *
 * Reports from browser extensions are dropped: they are the visitor's own add-ons, not the site. Only the parts
 * that say what was blocked are logged, with query strings cut (they could carry anything).
 */
import type { FastifyInstance } from 'fastify';

const MAX_BODY = 16 * 1024;
const EXTENSION = /^(chrome|moz|safari-web|ms-browser)-extension:/;

/** origin + path of a URL, or a CSP keyword (inline, eval) as is; never the query or fragment. */
function trim(v: unknown): string | null {
  if (typeof v !== 'string' || !v) return null;
  try {
    const u = new URL(v);
    return `${u.protocol}//${u.host}${u.pathname}`.slice(0, 300);
  } catch {
    return v.slice(0, 60);
  }
}

type Violation = { document: string | null; blocked: string | null; directive: string | null; source: string | null; line: number | null; disposition: string | null };

/** The violations in a report body of either format. */
export function violations(body: unknown): Violation[] {
  const one = (r: Record<string, unknown>): Violation => ({
    document: trim(r['documentURL'] ?? r['document-uri']),
    blocked: trim(r['blockedURL'] ?? r['blocked-uri']),
    directive: typeof (r['effectiveDirective'] ?? r['effective-directive'] ?? r['violated-directive']) === 'string'
      ? String(r['effectiveDirective'] ?? r['effective-directive'] ?? r['violated-directive']).slice(0, 60)
      : null,
    source: trim(r['sourceFile'] ?? r['source-file']),
    line: typeof (r['lineNumber'] ?? r['line-number']) === 'number' ? Number(r['lineNumber'] ?? r['line-number']) : null,
    disposition: typeof r['disposition'] === 'string' ? r['disposition'].slice(0, 20) : null,
  });
  // Reporting API: an array of { type: 'csp-violation', body }.
  if (Array.isArray(body)) {
    return body
      .filter((r): r is { type: string; body: Record<string, unknown> } => !!r && typeof r === 'object' && (r as { type?: unknown }).type === 'csp-violation' && typeof (r as { body?: unknown }).body === 'object')
      .slice(0, 20)
      .map((r) => one(r.body));
  }
  // report-uri: { "csp-report": { ... } }.
  const legacy = body && typeof body === 'object' ? (body as Record<string, unknown>)['csp-report'] : undefined;
  return legacy && typeof legacy === 'object' ? [one(legacy as Record<string, unknown>)] : [];
}

const fromExtension = (v: Violation) => [v.blocked, v.source].some((u) => !!u && EXTENSION.test(u));

export async function cspReportRoutes(app: FastifyInstance) {
  app.register(async (reports) => {
    const json = (_req: unknown, body: string, done: (err: Error | null, value?: unknown) => void) => {
      try {
        done(null, JSON.parse(body));
      } catch {
        done(null, null);
      }
    };
    for (const type of ['application/csp-report', 'application/reports+json']) {
      reports.addContentTypeParser(type, { parseAs: 'string', bodyLimit: MAX_BODY }, json);
    }

    reports.post('/v1/security/csp-report', { bodyLimit: MAX_BODY, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
      for (const v of violations(req.body)) {
        if (!fromExtension(v)) req.log.warn({ csp: v }, 'csp violation on the website');
      }
      return reply.code(204).send();
    });
  });
}
