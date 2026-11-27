import { createRequire } from 'node:module';

import type { FastifyInstance, FastifyRequest } from 'fastify';

import { env } from '../env.js';
import { healthSummary } from './health.js';

/**
 * The API's front door. Whoever knocks gets an answer in their own language: a reference page for a browser,
 * plain text for curl, JSON for everything else. Every value is live (the dependency checks, version, uptime,
 * network); nothing on it is decoration or made up.
 */

const { version } = createRequire(import.meta.url)('../../package.json') as { version: string };
const BOOTED = Date.now();
const CHAINS: Record<number, string> = { 8453: 'Base', 84532: 'Base Sepolia' };
const API = env.API_PUBLIC_URL.replace(/\/$/, '');
const APP = env.APP_URL.replace(/\/$/, '');

type State = 'up' | 'degraded' | 'down' | 'unknown';
const STATE_LABEL: Record<State, string> = { up: 'Operational', degraded: 'Degraded', down: 'Down', unknown: 'Not yet checked' };

/** The public routes worth knowing first. Each one exists; the table is not a full listing. */
const ROUTES = [
  { method: 'GET', path: '/v1/stocks', note: 'Every listed stock with its price and 24-hour change.' },
  { method: 'GET', path: '/v1/stocks/{address}/detail', note: 'One stock’s page: quote, chart, company, financials, news.' },
  { method: 'GET', path: '/v1/stocks/{address}/chart', note: 'Price history. Add ?range=1D, 1W, 1M or ALL.' },
  { method: 'GET', path: '/v1/health', note: 'Dependency checks. Answers 503 when a critical one fails.' },
  { method: 'POST', path: '/mcp', note: 'Model Context Protocol server, for AI agents.' },
] as const;

function span(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86_400);
  const h = Math.floor((s % 86_400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : m ? `${m}m ${s % 60}s` : `${s}s`;
}

async function about() {
  const health = await healthSummary();
  return {
    name: 'Stokd API',
    tagline: 'The service behind the Stokd app and website: stock prices, squads and accounts.',
    status: health.status,
    version,
    uptime: span(Date.now() - BOOTED),
    time: new Date().toISOString(),
    checkedAt: health.checkedAt,
    squads: { chain: CHAINS[env.SQUAD_CHAIN_ID] ?? `chain ${env.SQUAD_CHAIN_ID}`, chainId: env.SQUAD_CHAIN_ID },
    links: {
      app: APP,
      status: `${APP}/status`,
      health: `${API}/v1/health`,
      stocks: `${API}/v1/stocks`,
      agents: { mcp: `${API}/mcp`, setup: `${APP}/agents` },
    },
  };
}
type About = Awaited<ReturnType<typeof about>>;

function text(a: About) {
  const pad = (k: string) => k.padEnd(9);
  return `Stokd API

${pad('status')}${STATE_LABEL[a.status].toLowerCase()}
${pad('network')}${a.squads.chain} (${a.squads.chainId})
${pad('version')}${a.version}
${pad('uptime')}${a.uptime}

${ROUTES.map((r) => `${r.method.padEnd(5)}${r.path}`).join('\n')}

${pad('app')}${a.links.app}
${pad('status')}${a.links.status}
${pad('agents')}${a.links.agents.setup}

JSON: curl -H 'accept: application/json' ${API}/
`;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const host = (url: string) => url.replace(/^https?:\/\//, '');

function html(a: About) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light"><meta name="robots" content="noindex">
<title>Stokd API</title>
<style>
:root{--bg:#0b0b0a;--fg:#e9e7e1;--mute:#8b877f;--line:#252320;--accent:#d3cba9}
@media (prefers-color-scheme:light){:root{--bg:#fbfaf7;--fg:#1b1a17;--mute:#6d6961;--line:#e3dfd6;--accent:#5d5434}}
*{box-sizing:border-box}
html{background:var(--bg);color:var(--fg);-webkit-text-size-adjust:100%}
body{margin:0;font:15px/1.6 ui-sans-serif,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased}
main{max-width:720px;margin:0 auto;padding:72px 24px 96px}
.brand{display:flex;align-items:center;gap:10px;font-weight:600;letter-spacing:-.01em}
.brand svg{display:block}
.brand span{color:var(--mute);font-weight:500}
h1{margin:56px 0 0;font-size:34px;line-height:1.15;font-weight:600;letter-spacing:-.025em}
a{color:var(--fg);text-decoration-color:var(--line);text-underline-offset:3px}
a:hover{text-decoration-color:var(--accent);color:var(--accent)}
footer{margin-top:56px;display:flex;flex-wrap:wrap;gap:8px 28px;color:var(--mute);font-size:14px}
@media (max-width:560px){main{padding-top:48px}h1{margin-top:40px;font-size:28px}}
</style></head>
<body><main>
<div class="brand"><svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><rect x="1" y="11" width="4.5" height="8" rx="2.25"/><rect x="7.75" y="6" width="4.5" height="13" rx="2.25"/><rect x="14.5" y="1" width="4.5" height="18" rx="2.25"/></svg>Stokd <span>API</span></div>

<h1>Stokd API</h1>

<footer>
<a href="${esc(a.links.app)}">${esc(host(a.links.app))}</a>
<a href="${esc(a.links.status)}">Full status</a>
<a href="${esc(a.links.agents.setup)}">Agents</a>
<a href="${esc(a.links.health)}">Health JSON</a>
</footer>
</main></body></html>`;
}

function wants(req: FastifyRequest) {
  const accept = String(req.headers.accept ?? '');
  if (/application\/json/.test(accept)) return 'json';
  if (/text\/html/.test(accept)) return 'html';
  if (/^curl\//i.test(String(req.headers['user-agent'] ?? '')) || /text\/plain/.test(accept)) return 'text';
  return 'json';
}

export async function rootRoutes(app: FastifyInstance) {
  app.get('/', async (req, reply) => {
    reply.header('vary', 'accept, user-agent').header('cache-control', 'no-store');
    const a = await about();
    switch (wants(req)) {
      case 'html':
        // Inline styles only, no scripts, nothing loaded from elsewhere.
        return reply
          .header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
          .type('text/html; charset=utf-8')
          .send(html(a));
      case 'text':
        return reply.type('text/plain; charset=utf-8').send(text(a));
      default:
        return a;
    }
  });
}
