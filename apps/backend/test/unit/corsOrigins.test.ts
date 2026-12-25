/**
 * CORS_ORIGINS takes exact origins only (env.ts). env.ts validates on import and exits on a bad value, so each
 * case runs in its own process.
 */
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

function boot(origins: string) {
  const r = spawnSync(process.execPath, ['--import', 'tsx', '-e', "const { env } = await import('./src/env.ts'); console.log(JSON.stringify(env.CORS_ORIGINS));"], {
    cwd: ROOT,
    env: { ...process.env, CORS_ORIGINS: origins },
    encoding: 'utf8',
    timeout: 30_000,
  });
  return { ok: r.status === 0, out: r.stdout + r.stderr };
}

// Each case boots a fresh node process: slow when the whole suite runs at once.
describe('CORS_ORIGINS', { timeout: 30_000 }, () => {
  it('keeps a list of exact origins', () => {
    const r = boot(' https://www.stokdapp.xyz , http://localhost:3000 ');
    expect(r.ok).toBe(true);
    expect(r.out).toContain('["https://www.stokdapp.xyz","http://localhost:3000"]');
  });

  it('refuses to boot with a wildcard entry', () => {
    for (const bad of ['*', 'https://stokd-*-oladipo.vercel.app', 'https://www.stokdapp.xyz,*']) {
      const r = boot(bad);
      expect(r.ok, bad).toBe(false);
      expect(r.out).toContain('no wildcards');
    }
  });

  it('refuses an entry with a path', () => {
    const r = boot('https://www.stokdapp.xyz/app');
    expect(r.ok).toBe(false);
  });
});
