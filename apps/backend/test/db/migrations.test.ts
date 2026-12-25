import { readdirSync } from 'node:fs';

import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';

import { DRIZZLE_DIR, applyDown, applyUp, journal } from './migrations.js';

/** Migrations from here on are unapplied in production and must ship with a working .down.sql. */
const FIRST_WITH_DOWN = 10;

async function tables(db: PGlite) {
  const { rows } = await db.query<{ table_name: string }>(
    `select table_name from information_schema.tables where table_schema = 'public' order by 1`,
  );
  return rows.map((r) => r.table_name);
}

async function indexes(db: PGlite) {
  const { rows } = await db.query<{ indexname: string }>(`select indexname from pg_indexes where schemaname = 'public'`);
  return new Set(rows.map((r) => r.indexname));
}

async function constraints(db: PGlite) {
  const { rows } = await db.query<{ conname: string }>(
    `select conname from pg_constraint c join pg_namespace n on n.oid = c.connamespace where n.nspname = 'public'`,
  );
  return new Set(rows.map((r) => r.conname));
}

async function columnType(db: PGlite, table: string, column: string) {
  const { rows } = await db.query<{ data_type: string }>(
    `select data_type from information_schema.columns where table_schema = 'public' and table_name = $1 and column_name = $2`,
    [table, column],
  );
  return rows[0]?.data_type ?? null;
}

/** Everything a schema is made of, to compare two databases. */
async function shape(db: PGlite) {
  const { rows: cols } = await db.query<{ t: string; c: string; ty: string; n: string; d: string | null }>(
    `select table_name t, column_name c, data_type ty, is_nullable n, column_default d
       from information_schema.columns where table_schema = 'public' order by 1, 2`,
  );
  const { rows: cons } = await db.query<{ def: string; name: string }>(
    `select conname name, pg_get_constraintdef(c.oid) def from pg_constraint c
       join pg_namespace n on n.oid = c.connamespace where n.nspname = 'public' order by 1`,
  );
  const { rows: idx } = await db.query<{ indexdef: string }>(
    `select indexdef from pg_indexes where schemaname = 'public' order by indexname`,
  );
  return { cols, cons, idx: idx.map((r) => r.indexdef) };
}

// Replays every migration from scratch, some more than once: slow when the whole suite runs at once.
describe('migrations', { timeout: 30_000 }, () => {
  it('the journal lists every .sql file once, in numeric order', () => {
    const entries = journal();
    expect(entries.map((e) => e.idx)).toEqual(entries.map((_, i) => i));
    entries.forEach((e, i) => expect(e.tag.startsWith(String(i).padStart(4, '0') + '_')).toBe(true));
    const whens = entries.map((e) => e.when);
    expect([...whens].sort((a, b) => a - b)).toEqual(whens);

    const files = readdirSync(DRIZZLE_DIR)
      .filter((f) => f.endsWith('.sql') && !f.endsWith('.down.sql'))
      .map((f) => f.replace(/\.sql$/, ''))
      .sort();
    expect(files).toEqual(entries.map((e) => e.tag));
  });

  it('apply cleanly to an empty database, in journal order', async () => {
    const db = new PGlite();
    for (const entry of journal()) {
      await expect(applyUp(db, entry.tag), entry.tag).resolves.toBeUndefined();
    }
    const t = await tables(db);
    for (const name of ['users', 'squads', 'seats', 'squad_messages', 'agent_connections', 'push_outbox', 'revoked_wallets', 'push_receipts']) {
      expect(t).toContain(name);
    }
    expect(await columnType(db, 'price_alerts', 'target')).toBe('numeric');
    await db.close();
  });

  it('every migration from 0010 on rolls back with its .down.sql and re-applies to the same schema', async () => {
    const db = new PGlite();
    const entries = journal();
    for (const entry of entries) await applyUp(db, entry.tag);
    const before = await shape(db);

    const reversible = entries.filter((e) => e.idx >= FIRST_WITH_DOWN).reverse();
    expect(reversible.length).toBeGreaterThan(0);
    for (const entry of reversible) {
      await expect(applyDown(db, entry.tag), `${entry.tag}.down.sql`).resolves.toBeUndefined();
    }

    // Back to the 0009 schema.
    const t = await tables(db);
    expect(t).not.toContain('revoked_wallets');
    expect(t).not.toContain('push_outbox');
    expect(t).not.toContain('push_receipts');
    expect(await columnType(db, 'users', 'sessions_valid_after')).toBeNull();
    expect(await columnType(db, 'users', 'push_squads')).toBeNull();
    expect(await columnType(db, 'users', 'push_boosts')).toBeNull();
    expect(await columnType(db, 'price_alerts', 'target')).toBe('double precision');
    const idx = await indexes(db);
    expect(idx.has('users_email_unique')).toBe(false);
    expect(idx.has('portfolio_snapshots_user_id_at_index')).toBe(true);
    const con = await constraints(db);
    expect(con.has('squads_seats_taken_range')).toBe(false);
    expect(con.has('squad_messages_reply_to_fk')).toBe(false);

    for (const entry of [...reversible].reverse()) {
      await expect(applyUp(db, entry.tag), `${entry.tag} again`).resolves.toBeUndefined();
    }
    expect(await shape(db)).toEqual(before);
    await db.close();
  });

  it('the rollback of 0010 keeps alert prices', async () => {
    const db = new PGlite();
    for (const entry of journal()) await applyUp(db, entry.tag);
    const { rows } = await db.query<{ id: string }>(`insert into users (address) values ('0xabc') returning id`);
    await db.query(`insert into price_alerts (user_id, stock, direction, target) values ($1, '0xs', 'above', 123.45678901)`, [rows[0]!.id]);
    for (const entry of journal().filter((e) => e.idx >= FIRST_WITH_DOWN).reverse()) await applyDown(db, entry.tag);
    const { rows: after } = await db.query<{ target: number }>(`select target from price_alerts`);
    expect(after[0]!.target).toBeCloseTo(123.45678901, 8);
    await db.close();
  });
});
