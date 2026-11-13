#!/usr/bin/env node
// Runs the Expo CLI that lives in apps/mobile, so `npx expo start` works from the repo root.
const { spawn } = require('node:child_process');
const { existsSync } = require('node:fs');
const path = require('node:path');

const mobile = path.resolve(__dirname, '../../apps/mobile');
const cli = path.join(mobile, 'node_modules', '.bin', 'expo');

if (!existsSync(cli)) {
  console.error('Expo is not installed yet. Run `pnpm install` in the repo root first.');
  process.exit(1);
}

const child = spawn(cli, process.argv.slice(2), { cwd: mobile, stdio: 'inherit' });
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
child.on('exit', (code, signal) => process.exit(signal ? 1 : (code ?? 0)));
