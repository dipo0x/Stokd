/**
 * Test helpers: an in-process Postgres (PGlite, no server, no Docker) with Stokd's migrations applied
 * from apps/backend/drizzle exactly as the drizzle migrator splits them. Never reads DATABASE_URL.
 */
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PGlite } from '@electric-sql/pglite';

export const DRIZZLE_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'drizzle');

type JournalEntry = { idx: number; tag: string; when: number };

export function journal(): JournalEntry[] {
  const raw = JSON.parse(readFileSync(join(DRIZZLE_DIR, 'meta', '_journal.json'), 'utf8')) as { entries: JournalEntry[] };
  return raw.entries;
}

/** The statements of one migration, split the way drizzle's migrator splits them. */
export function upStatements(tag: string): string[] {
  return readFileSync(join(DRIZZLE_DIR, `${tag}.sql`), 'utf8')
    .split('--> statement-breakpoint')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function downPath(tag: string) {
  return join(DRIZZLE_DIR, `${tag}.down.sql`);
}

/** Runs one migration in a transaction, as the drizzle migrator does. */
export async function applyUp(db: PGlite, tag: string) {
  await db.transaction(async (tx) => {
    for (const statement of upStatements(tag)) await tx.exec(statement);
  });
}

export async function applyDown(db: PGlite, tag: string) {
  const path = downPath(tag);
  if (!existsSync(path)) throw new Error(`${tag} has no .down.sql`);
  // The down files carry their own BEGIN/COMMIT.
  await db.exec(readFileSync(path, 'utf8'));
}

/** A fresh in-memory database with every migration in the journal applied in order. */
export async function migratedDb() {
  const db = new PGlite();
  for (const entry of journal()) await applyUp(db, entry.tag);
  return db;
}
