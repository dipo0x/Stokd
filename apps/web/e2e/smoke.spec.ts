import { expect, test, type Page } from '@playwright/test';

/**
 * Smoke suite for the production build: every page loads with no console error, no uncaught error and no
 * Content-Security-Policy violation, and the Base Account sign-in popup still opens under the CSP.
 * Reads the live API (real stocks only), so it needs network access.
 */

const API = process.env.NEXT_PUBLIC_API_URL ?? 'https://api.stokdapp.xyz';

type Problems = { console: string[]; page: string[]; csp: string[] };

declare global {
  interface Window {
    __csp?: string[];
  }
}

/**
 * The live API only allows the production site's origin (CORS), so a local build can't read it directly. Pass
 * its real responses through with this origin allowed. Playwright routes requests after the browser has
 * applied the CSP, so connect-src is still enforced exactly as on the real site.
 */
async function allowApiCors(page: Page) {
  const apiOrigin = new URL(API).origin;
  await page.route(`${apiOrigin}/**`, async (route) => {
    const origin = new URL(page.url()).origin;
    // As the real API answers: credentials on (the session cookies) and the X-Stokd-Client header allowed.
    const cors = {
      'access-control-allow-origin': origin,
      'access-control-allow-credentials': 'true',
      'access-control-allow-headers': 'content-type, x-stokd-client',
      'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
      vary: 'Origin',
    };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const res = await route.fetch();
    await route.fulfill({ response: res, headers: { ...res.headers(), ...cors } });
  });
}

/** Starts collecting problems; call before the first navigation. */
async function watch(page: Page): Promise<Problems> {
  const p: Problems = { console: [], page: [], csp: [] };
  await allowApiCors(page);
  await page.addInitScript(() => {
    window.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => {
      window.__csp!.push(`${e.effectiveDirective} blocked ${e.blockedURI || '(inline)'} at ${e.sourceFile}:${e.lineNumber}`);
    });
  });
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    // Logos go through Next's image optimiser, which fetches api.coinbase.com server side. Where that host
    // is unreachable (some networks block it), the optimiser answers 504: a network fact, not a site bug.
    if (!logoHostUp && m.location().url.includes('/_next/image?') && /status of 50[24]/.test(m.text())) return;
    p.console.push(m.text());
  });
  page.on('pageerror', (e) => p.page.push(e.message));
  return p;
}

async function settle(page: Page) {
  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
  await page.waitForTimeout(1_000);
}

async function expectClean(page: Page, p: Problems) {
  p.csp.push(...(await page.evaluate(() => window.__csp ?? [])));
  // Pages keep polling the API; let calls still in flight end quietly with the test.
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  expect(p.csp, 'CSP violations').toEqual([]);
  expect(p.page, 'uncaught page errors').toEqual([]);
  expect(p.console, 'console errors').toEqual([]);
}

let stockAddress = '';
let logoHostUp = true;
test.beforeAll(async ({ request }) => {
  logoHostUp = await request
    .head('https://api.coinbase.com/', { timeout: 8_000 })
    .then(() => true)
    .catch(() => false);
  if (!logoHostUp) console.warn('api.coinbase.com is unreachable from here: ignoring logo 504s from /_next/image');
  const res = await request.get(`${API}/v1/stocks`);
  expect(res.ok()).toBeTruthy();
  const { stocks } = (await res.json()) as { stocks: { address: string }[] };
  expect(stocks.length).toBeGreaterThan(0);
  stockAddress = stocks[0]!.address;
});

const PAGES = ['/', '/dashboard', '/stocks', 'STOCK', '/status', '/agents', '/connect'];

for (const path of PAGES) {
  test(`loads ${path === 'STOCK' ? '/stocks/[address]' : path} cleanly`, async ({ page }) => {
    const url = path === 'STOCK' ? `/stocks/${stockAddress}` : path;
    const problems = await watch(page);
    // Not 'load': third-party logos (api.coinbase.com) can be slow, and that says nothing about the CSP.
    const res = await page.goto(url, { waitUntil: 'domcontentloaded' });
    expect(res, 'main response').not.toBeNull();
    expect(res!.status(), `status of ${url}`).toBeGreaterThanOrEqual(200);
    expect(res!.status(), `status of ${url}`).toBeLessThan(300);
    await settle(page);
    await expectClean(page, problems);
  });
}

test('security headers on pages', async ({ request }) => {
  for (const url of ['/', '/dashboard']) {
    const res = await request.get(url);
    const h = res.headers();
    const csp = h['content-security-policy'] ?? '';
    expect(csp).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).not.toContain("'unsafe-eval'");
    expect(h['x-frame-options']).toBe('DENY');
    expect(h['x-content-type-options']).toBe('nosniff');
    expect(h['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(h['cross-origin-opener-policy']).toBe('same-origin-allow-popups');
    expect(h['permissions-policy']).toContain('camera=()');
    expect(h['cache-control']).toContain('no-store');
    // `next start` is a production build, so HSTS is on; it's fine for it to be absent elsewhere.
    if (h['strict-transport-security']) expect(h['strict-transport-security']).toContain('includeSubDomains');
    // A new nonce on every response.
    const again = (await request.get(url)).headers()['content-security-policy'];
    expect(again).not.toBe(csp);
  }
});

test('sign-in opens the Base Account popup', async ({ page, context }) => {
  // Stand in for the wallet page so the test checks our side (the SDK opens the popup under our CSP and COOP)
  // without depending on keys.coinbase.com being reachable. Nothing is signed.
  await context.route('https://keys.coinbase.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Base Account (stub)</title>' }),
  );
  const problems = await watch(page);
  await page.goto('/dashboard', { waitUntil: 'domcontentloaded' });
  const button = page.locator('.login .btn');
  await expect(button).toBeVisible();
  const [popup] = await Promise.all([page.waitForEvent('popup'), button.click()]);
  await popup.waitForURL((u) => u.hostname === 'keys.coinbase.com', { timeout: 20_000 });
  expect(new URL(popup.url()).hostname).toBe('keys.coinbase.com');
  await popup.close();
  await settle(page);
  // Closing the popup cancels sign-in; that is reported in the page, not as a console error or a CSP block.
  problems.console = problems.console.filter((m) => !/closed|rejected|cancel/i.test(m));
  await expectClean(page, problems);
});
