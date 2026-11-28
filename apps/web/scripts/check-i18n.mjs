// Checks every locale file against the English sources: missing keys, unknown keys, and placeholders
// ({n}, {symbol}) or [bracketed] accents that differ from English. Run: node scripts/check-i18n.mjs [locale]
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/lib/i18n');
const ENTRY = /^\s*'([^']+)':\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|`((?:[^`\\]|\\.)*)`)\s*,?\s*(?:\/\/.*)?$/;

function read(file) {
  const out = new Map();
  // An entry may wrap: a line that is only a quoted key and a colon is joined with the line after it.
  const text = readFileSync(file, 'utf8').replace(/^(\s*'[^']+':)\s*\n\s*/gm, '$1 ');
  for (const line of text.split('\n')) {
    const m = ENTRY.exec(line);
    if (m) out.set(m[1], m[2] ?? m[3] ?? m[4] ?? '');
  }
  return out;
}
const en = new Map([...read(`${dir}/en-shell.ts`), ...read(`${dir}/en-app.ts`), ...read(`${dir}/en-stock.ts`)]);
// Keys from the other English files (prices, pages, help, residence) are translated only where someone chose to,
// and fall back to English otherwise, so a locale may carry them without them counting as unknown.
const known = new Set(
  readdirSync(dir)
    .filter((f) => /^en-.*\.ts$/.test(f))
    .flatMap((f) => [...read(`${dir}/${f}`).keys()]),
);
const marks = (s) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort().join(' ') + '|' + (s.match(/\[/g)?.length ?? 0);

const only = process.argv[2];
let bad = 0;
for (const f of readdirSync(`${dir}/locales`).filter((f) => f.endsWith('.ts') && (!only || f === `${only}.ts`))) {
  const loc = read(`${dir}/locales/${f}`);
  const missing = [...en.keys()].filter((k) => !loc.has(k));
  const extra = [...loc.keys()].filter((k) => !known.has(k));
  const broken = [...loc].filter(([k, v]) => en.has(k) && marks(v) !== marks(en.get(k))).map(([k]) => k);
  const same = [...loc].filter(([k, v]) => en.has(k) && v === en.get(k) && /[a-z]{4,}/i.test(v)).length;
  console.log(`${f}: ${loc.size}/${en.size} keys, ${missing.length} missing, ${extra.length} unknown, ${broken.length} with wrong placeholders, ${same} identical to English`);
  if (missing.length) console.log('  missing:', missing.slice(0, 12).join(', '), missing.length > 12 ? '…' : '');
  if (extra.length) console.log('  unknown:', extra.slice(0, 12).join(', '));
  if (broken.length) console.log('  placeholders:', broken.slice(0, 12).join(', '));
  bad += missing.length + extra.length + broken.length;
}
console.log(`English keys: ${en.size}`);
process.exit(bad ? 1 : 0);
