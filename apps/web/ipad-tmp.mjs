import { chromium } from '@playwright/test';
const SHOTS = process.env.SHOTS, API = 'http://localhost:4000', WEB = 'http://localhost:3000';
const s = await (await fetch(`${API}/v1/auth/dev`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address: '0x11071291c9239848f770fe558174fa90574b5453' }) })).json();
const browser = await chromium.launch();
for (const [name, w, h] of [['portrait', 820, 1180], ['landscape', 1180, 820]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: true, isMobile: false });
  await ctx.addInitScript(([t, a]) => { localStorage.setItem('stokd:token', t); localStorage.setItem('stokd:address', a); localStorage.setItem('stokd:signin', 'wallet'); localStorage.setItem('stokd:theme', 'dark'); }, [s.token, s.address]);
  const p = await ctx.newPage();
  await p.goto(WEB + '/', { waitUntil: 'networkidle', timeout: 90000 });
  await p.screenshot({ path: `${SHOTS}/home-${name}.png`, fullPage: true });
  // Images on the homepage that are wider than their section or taller than the screen.
  const big = await p.evaluate(() => [...document.querySelectorAll('main img, main video, main svg')].map((el) => { const r = el.getBoundingClientRect(); return { tag: el.tagName, cls: (el.className?.baseVal ?? el.className ?? '').toString().slice(0, 40), src: (el.getAttribute('src') || '').slice(0, 50), w: Math.round(r.width), h: Math.round(r.height) }; }).filter((x) => x.h > innerHeight * 0.7 || x.w > innerWidth));
  const overflow = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  await p.goto(WEB + '/dashboard', { waitUntil: 'networkidle', timeout: 90000 });
  await p.waitForTimeout(1500);
  await p.screenshot({ path: `${SHOTS}/dash-${name}.png`, fullPage: false });
  const dash = await p.evaluate(() => { const q = (s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.x), w: Math.round(r.width) }; }; return { shell: getComputedStyle(document.querySelector('.shell')).gridTemplateColumns, side: q('.side'), main: q('.main'), ask: q('.ask-panel, .shell > aside'), g4: getComputedStyle(document.querySelector('.grid.g4') ?? document.body).gridTemplateColumns, overflow: document.documentElement.scrollWidth - innerWidth }; });
  console.log(name, JSON.stringify({ homeOverflow: overflow, bigOnHome: big.slice(0, 8), dash }));
  await ctx.close();
}
await browser.close();
