// Checks each locale against English: missing keys, unknown keys, placeholder mismatches, duplicate keys across areas.
// Usage: node scripts/check-i18n.mjs [locale]
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// fileURLToPath, not .pathname: a checkout under a folder with a space in its name must work too.
const dir = fileURLToPath(new URL('../src/lib/i18n/', import.meta.url));
const entries = (src) => {
  const out = new Map();
  const re = /^\s*'([^']+)':\s*((?:'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`)(?:\s*\+\s*(?:'(?:[^'\\]|\\.)*'))*)\s*,?\s*$/gm;
  let m;
  while ((m = re.exec(src))) out.set(m[1], m[2]);
  // Entries whose value wraps onto the next line.
  const re2 = /^\s*'([^']+)':\s*\n\s*((?:'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"))/gm;
  while ((m = re2.exec(src))) if (!out.has(m[1])) out.set(m[1], m[2]);
  return out;
};
const vars = (v) => [...new Set(v.match(/\{(\w+)\}/g) ?? [])].sort().join(',');

const en = new Map();
let dupes = 0;
for (const f of readdirSync(join(dir, 'en')).filter((f) => f.endsWith('.ts') && f !== 'index.ts')) {
  for (const [k, v] of entries(readFileSync(join(dir, 'en', f), 'utf8'))) {
    if (en.has(k)) { console.log(`duplicate English key ${k} (${f})`); dupes++; }
    en.set(k, v);
  }
}
const only = process.argv[2];
for (const f of readdirSync(join(dir, 'locales')).filter((f) => f.endsWith('.ts')).sort()) {
  if (only && f !== `${only}.ts`) continue;
  const d = entries(readFileSync(join(dir, 'locales', f), 'utf8'));
  const missing = [...en.keys()].filter((k) => !d.has(k));
  const unknown = [...d.keys()].filter((k) => !en.has(k));
  const bad = [...d].filter(([k, v]) => en.has(k) && vars(v) !== vars(en.get(k)));
  console.log(`${f}: ${d.size}/${en.size} keys, ${missing.length} missing, ${unknown.length} unknown, ${bad.length} with wrong placeholders`);
  if (only) {
    missing.slice(0, 40).forEach((k) => console.log('  missing', k));
    unknown.forEach((k) => console.log('  unknown', k));
    bad.forEach(([k]) => console.log('  placeholders', k));
  }
}
console.log(`English keys: ${en.size}${dupes ? `, ${dupes} duplicates` : ''}`);
