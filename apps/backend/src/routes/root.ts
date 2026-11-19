import { createRequire } from 'node:module';

import type { FastifyInstance, FastifyRequest } from 'fastify';

import { env } from '../env.js';

/**
 * The API's front door. Whoever knocks gets an answer in their own language: a small page for a browser,
 * a banner for curl, JSON for everything else. Every value is live (version, uptime, chain); nothing is made up.
 */

const { version } = createRequire(import.meta.url)('../../package.json') as { version: string };
const BOOTED = Date.now();
const CHAINS: Record<number, string> = { 8453: 'Base', 84532: 'Base Sepolia' };
const API = env.API_PUBLIC_URL.replace(/\/$/, '');
const APP = env.APP_URL.replace(/\/$/, '');

function uptime() {
  const s = Math.floor((Date.now() - BOOTED) / 1000);
  const d = Math.floor(s / 86_400);
  const h = Math.floor((s % 86_400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h ${m}m` : h ? `${h}h ${m}m` : m ? `${m}m ${s % 60}s` : `${s}s`;
}

function about() {
  const chain = CHAINS[env.SQUAD_CHAIN_ID] ?? `chain ${env.SQUAD_CHAIN_ID}`;
  return {
    name: 'Stokd API',
    tagline: 'Buy tokenized US stocks with your friends, one squad at a time. On Base.',
    status: 'up',
    version,
    uptime: uptime(),
    time: new Date().toISOString(),
    squads: { chain, chainId: env.SQUAD_CHAIN_ID },
    links: {
      app: APP,
      status: `${APP}/status`,
      health: `${API}/v1/health`,
      stocks: `${API}/v1/stocks`,
      agents: { mcp: `${API}/mcp`, setup: `${APP}/agents` },
    },
  };
}

const BANNER = String.raw`
   ███████╗████████╗ ██████╗ ██╗  ██╗██████╗
   ██╔════╝╚══██╔══╝██╔═══██╗██║ ██╔╝██╔══██╗
   ███████╗   ██║   ██║   ██║█████╔╝ ██║  ██║
   ╚════██║   ██║   ██║   ██║██╔═██╗ ██║  ██║
   ███████║   ██║   ╚██████╔╝██║  ██╗██████╔╝
   ╚══════╝   ╚═╝    ╚═════╝ ╚═╝  ╚═╝╚═════╝ `;

function text() {
  const a = about();
  return `${BANNER}

   ${a.tagline}

   status   ● ${a.status}
   version  ${a.version}
   uptime   ${a.uptime}
   squads   ${a.squads.chain} (${a.squads.chainId})

   app      ${a.links.app}
   status   ${a.links.status}
   stocks   ${a.links.stocks}
   agents   ${a.links.agents.mcp}

   Ask for JSON with: curl -H 'accept: application/json' ${API}/
`;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function html() {
  const a = about();
  const link = (label: string, href: string) => `<a href="${esc(href)}"><span>${esc(label)}</span><b>${esc(href.replace(/^https?:\/\//, ''))}</b></a>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Stokd API</title><meta name="robots" content="noindex">
<style>
:root{--bg:#0c0b0a;--card:#171614;--line:#2a2825;--fg:#edebe6;--mute:#8f8b83;--gold:#d9d0ae;--up:#2fd574}
*{box-sizing:border-box}html,body{margin:0;background:var(--bg);color:var(--fg)}
body{min-height:100vh;display:grid;place-items:center;padding:32px 16px;font:15px/1.6 ui-sans-serif,-apple-system,"Segoe UI",sans-serif;
background:radial-gradient(60% 50% at 50% 0%,rgba(217,208,174,.13),transparent 70%),var(--bg)}
main{width:min(560px,100%)}
.mark{font-size:13px;letter-spacing:.18em;text-transform:uppercase;color:var(--gold)}
h1{margin:10px 0 6px;font-size:clamp(34px,7vw,48px);line-height:1.05;letter-spacing:-.04em}
h1 em{font-style:normal;color:var(--gold)}
p{margin:0;color:var(--mute)}
.live{margin-top:22px;display:inline-flex;align-items:center;gap:10px;padding:8px 14px;border:1px solid var(--line);border-radius:999px;background:var(--card);font-size:13px}
.live i{width:8px;height:8px;border-radius:50%;background:var(--up);box-shadow:0 0 0 0 rgba(47,213,116,.6);animation:pulse 2s infinite}
@keyframes pulse{70%{box-shadow:0 0 0 9px rgba(47,213,116,0)}100%{box-shadow:0 0 0 0 rgba(47,213,116,0)}}
dl{margin:22px 0 0;display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
dl div{padding:14px;border:1px solid var(--line);border-radius:14px;background:var(--card)}
dt{font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:var(--mute)}dd{margin:4px 0 0;font:600 15px ui-monospace,Menlo,monospace}
nav{margin-top:22px;display:grid;gap:8px}
nav a{display:flex;justify-content:space-between;gap:16px;padding:13px 16px;border:1px solid var(--line);border-radius:14px;background:var(--card);color:var(--fg);text-decoration:none;transition:border-color .2s,transform .2s}
nav a:hover{border-color:var(--gold);transform:translateX(3px)}
nav span{color:var(--mute)}nav b{font:500 13px ui-monospace,Menlo,monospace;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
footer{margin-top:22px;font:12px ui-monospace,Menlo,monospace;color:var(--mute)}
@media (max-width:480px){dl{grid-template-columns:1fr 1fr}}
@media (prefers-reduced-motion:reduce){.live i{animation:none}nav a{transition:none}}
</style></head>
<body><main>
<div class="mark">Stokd · API</div>
<h1>You found the <em>engine room.</em></h1>
<p>${esc(a.tagline)} The app lives at the link below; this is what powers it.</p>
<div class="live"><i></i>All systems answering · up ${esc(a.uptime)}</div>
<dl>
<div><dt>Version</dt><dd>${esc(a.version)}</dd></div>
<div><dt>Squads on</dt><dd>${esc(a.squads.chain)}</dd></div>
<div><dt>Chain id</dt><dd>${a.squads.chainId}</dd></div>
</dl>
<nav>
${link('Open the app', a.links.app)}
${link('Live status', a.links.status)}
${link('Stocks, as JSON', a.links.stocks)}
${link('Connect an AI agent', a.links.agents.setup)}
</nav>
<footer>curl ${esc(API)}/ for the banner · ask for application/json for data</footer>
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
    switch (wants(req)) {
      case 'html':
        // Inline styles only, no scripts, nothing loaded from elsewhere.
        return reply
          .header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
          .type('text/html; charset=utf-8')
          .send(html());
      case 'text':
        return reply.type('text/plain; charset=utf-8').send(text());
      default:
        return about();
    }
  });
}
