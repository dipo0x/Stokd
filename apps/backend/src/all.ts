/**
 * Runs the API and the worker together, for hosts with no separate background-worker plan (Render's free tier).
 * Each stays its own process, so a slow RPC in the indexer still never blocks requests. If either one exits, the
 * other is stopped and this process exits with the same code, so the platform restarts both. SIGTERM and SIGINT
 * are forwarded to both so each shuts down gracefully (see api.ts and worker.ts).
 */
import { type ChildProcess, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const entry = (file: string) => fileURLToPath(new URL(file, import.meta.url));
const children: { name: string; child: ChildProcess }[] = [
  { name: 'api', child: spawn(process.execPath, [entry('./api.js')], { stdio: 'inherit', env: { ...process.env, STOKD_PROCESS: 'api' } }) },
  { name: 'worker', child: spawn(process.execPath, [entry('./worker.js')], { stdio: 'inherit', env: { ...process.env, STOKD_PROCESS: 'worker' } }) },
];

let exitCode: number | null = null;
function stopAll(signal: NodeJS.Signals) {
  for (const { child } of children) if (child.exitCode === null && !child.killed) child.kill(signal);
}

for (const { name, child } of children) {
  child.once('exit', (code, signal) => {
    console.error(`${name} exited (code ${code}, signal ${signal})`);
    exitCode ??= code ?? 1;
    stopAll('SIGTERM');
    if (children.every((c) => c.child.exitCode !== null || c.child.signalCode !== null)) process.exit(exitCode);
  });
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    exitCode ??= 0;
    stopAll(signal);
  });
}
