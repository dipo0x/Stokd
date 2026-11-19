/**
 * The constraints added in 0010-0012 actually reject bad rows, and the foreign keys cascade the way
 * DATABASE.md says. Runs against an in-process Postgres (PGlite); never touches DATABASE_URL.
 */
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { migratedDb } from './migrations.js';

let db: PGlite;
let n = 0;
/** A fresh lowercase address for each row, so tests never collide. */
const addr = () => `0x${(++n).toString(16).padStart(40, '0')}`;

beforeAll(async () => {
  db = await migratedDb();
});
afterAll(async () => {
  await db.close();
});

/** Expects the statement to fail on the named constraint. */
async function rejects(sql: string, params: unknown[], constraint: string) {
  await expect(db.query(sql, params)).rejects.toThrow(new RegExp(`"${constraint}"`));
}

async function user(email: string | null = null) {
  const { rows } = await db.query<{ id: string; address: string }>(
    `insert into users (address, email) values ($1, $2) returning id, address`,
    [addr(), email],
  );
  return rows[0]!;
}

async function squad(seats = 3, seatsTaken = 0) {
  const squadId = String(++n);
  await db.query(
    `insert into squads (chain_id, squad_id, creator, stock, seats, seat_price, deadline, seats_taken, created_tx, created_at)
     values (8453, $1, $2, $3, $4, 1000000, now() + interval '1 day', $5, '0xtx', now())`,
    [squadId, addr(), addr(), seats, seatsTaken],
  );
  return squadId;
}

async function seatsTaken(squadId: string) {
  const { rows } = await db.query<{ seats_taken: number }>(`select seats_taken from squads where chain_id = 8453 and squad_id = $1`, [squadId]);
  return rows[0]!.seats_taken;
}

describe('squads and seats', () => {
  it('rejects seats_taken above seats, negative seats_taken and zero seats', async () => {
    const id = await squad(2, 2);
    await rejects(`update squads set seats_taken = 3 where squad_id = $1`, [id], 'squads_seats_taken_range');
    await rejects(`update squads set seats_taken = -1 where squad_id = $1`, [id], 'squads_seats_taken_range');
    await rejects(`update squads set seats = 0, seats_taken = 0 where squad_id = $1`, [id], 'squads_seats_positive');
  });

  it('rejects negative amounts', async () => {
    const id = await squad();
    await rejects(`update squads set seat_price = -1 where squad_id = $1`, [id], 'squads_seat_price_non_negative');
    await rejects(`update squads set usdc_in = -5 where squad_id = $1`, [id], 'squads_usdc_in_non_negative');
    await rejects(
      `insert into seats (chain_id, squad_id, member, payer, amount, tx_hash, taken_at) values (8453, $1, $2, $2, -1, '0xtx', now())`,
      [id, addr()],
      'seats_amount_non_negative',
    );
  });

  it('allows one seat per member per squad', async () => {
    const id = await squad();
    const member = addr();
    const insert = `insert into seats (chain_id, squad_id, member, payer, amount, tx_hash, taken_at) values (8453, $1, $2, $2, 1000000, '0xtx', now())`;
    await db.query(insert, [id, member]);
    await rejects(insert, [id, member], 'seats_chain_id_squad_id_member_pk');
  });

  // PGlite is one connection, so these run one after another rather than truly in parallel. On a real
  // server under READ COMMITTED the second UPDATE waits for the first's row lock, then re-checks its
  // WHERE against the committed row, which gives the same outcome. What this proves is the guard itself.
  it('conditional increments never take more seats than there are', async () => {
    const id = await squad(3, 1);
    const take = () =>
      db.query(
        `update squads set seats_taken = seats_taken + 1
          where chain_id = 8453 and squad_id = $1 and status = 'open' and seats_taken < seats
          returning seats_taken`,
        [id],
      );
    const results = await Promise.all([take(), take(), take(), take()]);
    expect(results.filter((r) => r.rows.length === 1)).toHaveLength(2);
    expect(await seatsTaken(id)).toBe(3);
  });

  it('an unguarded increment past the last seat is stopped by the check constraint', async () => {
    const id = await squad(2, 2);
    await rejects(`update squads set seats_taken = seats_taken + 1 where squad_id = $1`, [id], 'squads_seats_taken_range');
    expect(await seatsTaken(id)).toBe(2);
  });

  it('a failed seat in a transaction leaves nothing behind', async () => {
    const id = await squad(1, 1);
    const member = addr();
    await expect(
      db.transaction(async (tx) => {
        await tx.query(
          `insert into seats (chain_id, squad_id, member, payer, amount, tx_hash, taken_at) values (8453, $1, $2, $2, 1, '0xtx', now())`,
          [id, member],
        );
        await tx.query(`update squads set seats_taken = seats_taken + 1 where squad_id = $1`, [id]);
      }),
    ).rejects.toThrow(/squads_seats_taken_range/);
    const { rows } = await db.query(`select 1 from seats where squad_id = $1`, [id]);
    expect(rows).toHaveLength(0);
  });
});

describe('other amounts', () => {
  it('rejects negative boost, allowance and snapshot amounts and a zero alert price', async () => {
    await rejects(
      `insert into boost_pools (chain_id, pool_id, sponsor, stock, rate_bps, cap_per_buyer, deposited, spent, ends_at, created_tx, created_at)
       values (8453, 1, $1, $1, 200, 1, 10, -1, now(), '0xtx', now())`,
      [addr()],
      'boost_pools_spent_non_negative',
    );
    await rejects(
      `insert into boost_pools (chain_id, pool_id, sponsor, stock, rate_bps, cap_per_buyer, deposited, ends_at, created_tx, created_at)
       values (8453, 2, $1, $1, 10001, 1, 10, now(), '0xtx', now())`,
      [addr()],
      'boost_pools_rate_bps_range',
    );
    await rejects(
      `insert into allowances (chain_id, grant_id, sponsor, member, balance, week_start, created_tx, created_at, updated_at)
       values (8453, 1, $1, $1, -1, now(), '0xtx', now(), now())`,
      [addr()],
      'allowances_balance_non_negative',
    );
    await rejects(
      `insert into allowance_buys (chain_id, tx, log_index, grant_id, member, stock, usdc_in, stock_out, at)
       values (8453, '0xtx', 0, 1, $1, $1, -1, 1, now())`,
      [addr()],
      'allowance_buys_usdc_in_non_negative',
    );
    const u = await user();
    await rejects(
      `insert into portfolio_snapshots (user_id, value, invested) values ($1, -1, 0)`,
      [u.id],
      'portfolio_snapshots_value_non_negative',
    );
    await rejects(
      `insert into price_alerts (user_id, stock, direction, target) values ($1, '0xs', 'above', 0)`,
      [u.id],
      'price_alerts_target_positive',
    );
    await rejects(`insert into email_codes (email, code_hash, attempts, expires_at) values ('a@b.co', 'h', -1, now())`, [], 'email_codes_attempts_non_negative');
  });

  it('stores alert prices exactly', async () => {
    const u = await user();
    const { rows } = await db.query<{ target: string }>(
      `insert into price_alerts (user_id, stock, direction, target) values ($1, '0xs', 'above', 0.1 + 0.2) returning target::text`,
      [u.id],
    );
    expect(rows[0]!.target).toBe('0.30000000');
  });
});

describe('users', () => {
  it('rejects a duplicate email and an uppercase email', async () => {
    await user('same@stokd.app');
    await rejects(`insert into users (address, email) values ($1, 'same@stokd.app')`, [addr()], 'users_email_unique');
    await rejects(`insert into users (address, email) values ($1, 'Same@Stokd.app')`, [addr()], 'users_email_lower');
  });

  it('new users get Squad and Boost push alerts on by default', async () => {
    const u = await user();
    const { rows } = await db.query<{ push_squads: boolean; push_boosts: boolean }>(
      `select push_squads, push_boosts from users where id = $1`,
      [u.id],
    );
    expect(rows[0]).toEqual({ push_squads: true, push_boosts: true });
    await expect(db.query(`update users set push_squads = null where id = $1`, [u.id])).rejects.toThrow(/push_squads/);
  });

  it('a push receipt needs an existing user', async () => {
    await rejects(
      `insert into push_receipts (ticket_id, token, user_id, push_key) values ('t-orphan', 'tok', gen_random_uuid(), 'k')`,
      [],
      'push_receipts_user_id_users_id_fk',
    );
  });

  it('allows any number of accounts with no email', async () => {
    await user(null);
    await expect(user(null)).resolves.toBeTruthy();
  });

  it('keeps addresses and handles lowercase', async () => {
    await rejects(`insert into users (address) values ('0xABC')`, [], 'users_address_lower');
    await rejects(`insert into users (address, handle) values ($1, 'Alice')`, [addr()], 'users_handle_format');
  });
});

describe('squad chat', () => {
  async function message(kind: string, author: string | null, body = 'hi', replyTo: string | null = null) {
    const { rows } = await db.query<{ id: string }>(
      `insert into squad_messages (chain_id, squad_id, author, kind, body, reply_to) values (8453, 1, $1, $2, $3, $4) returning id::text`,
      [author, kind, body, replyTo],
    );
    return rows[0]!.id;
  }
  const insert = `insert into squad_messages (chain_id, squad_id, author, kind, body) values (8453, 1, $1, $2, $3)`;

  it('limits the body to 1-4000 characters', async () => {
    await rejects(insert, [addr(), 'text', ''], 'squad_messages_body_length');
    await rejects(insert, [addr(), 'text', 'x'.repeat(4001)], 'squad_messages_body_length');
    await expect(message('text', addr(), 'x'.repeat(4000))).resolves.toBeTruthy();
  });

  it('only accepts known kinds', async () => {
    // No author, so only the kind rule can object.
    await rejects(insert, [null, 'admin', 'hi'], 'squad_messages_kind');
  });

  it('a member message has an author; Stokd and system messages have none', async () => {
    await rejects(insert, [null, 'text', 'hi'], 'squad_messages_author_kind');
    await rejects(insert, [addr(), 'stokd', 'hi'], 'squad_messages_author_kind');
    await rejects(insert, [addr(), 'system', 'hi'], 'squad_messages_author_kind');
    await expect(message('stokd', null)).resolves.toBeTruthy();
  });

  it('keeps authors lowercase', async () => {
    await rejects(insert, ['0xABC', 'text', 'hi'], 'squad_messages_author_lower');
  });

  it('deleting a replied-to message nulls reply_to', async () => {
    const question = await message('text', addr(), 'q');
    const answer = await message('stokd', null, 'a', question);
    await db.query(`delete from squad_messages where id = $1`, [question]);
    const { rows } = await db.query<{ reply_to: string | null }>(`select reply_to from squad_messages where id = $1`, [answer]);
    expect(rows[0]!.reply_to).toBeNull();
  });

  it('rejects a reply to a message that does not exist', async () => {
    await rejects(
      `insert into squad_messages (chain_id, squad_id, author, kind, body, reply_to) values (8453, 1, null, 'stokd', 'a', 999999999)`,
      [],
      'squad_messages_reply_to_fk',
    );
  });
});

describe('agents and auth', () => {
  async function client() {
    const id = `stk_${++n}`;
    await db.query(`insert into oauth_clients (id, name, redirect_uris) values ($1, 'AI app', '["https://x.test/cb"]')`, [id]);
    return id;
  }

  it('agent_limits: per_trade above zero and no more than daily', async () => {
    const sql = `insert into agent_limits (address, per_trade, daily, chain_id, permission) values ($1, $2, $3, 8453, '{}')`;
    await rejects(sql, [addr(), '200', '100'], 'agent_limits_caps');
    await rejects(sql, [addr(), '0', '100'], 'agent_limits_caps');
    await expect(db.query(sql, [addr(), '100', '100'])).resolves.toBeTruthy();
  });

  it('refresh_hash is unique', async () => {
    const c = await client();
    const sql = `insert into agent_connections (address, client_id, client_name, refresh_hash) values ($1, $2, 'AI app', 'samehash')`;
    await db.query(sql, [addr(), c]);
    await rejects(sql, [addr(), c], 'agent_connections_refresh_hash_index');
  });

  it('agent connections and codes need a registered client', async () => {
    await rejects(
      `insert into agent_connections (address, client_id, client_name, refresh_hash) values ($1, 'stk_missing', 'x', 'h1')`,
      [addr()],
      'agent_connections_client_id_oauth_clients_id_fk',
    );
  });

  it('agent connection addresses are lowercase', async () => {
    const c = await client();
    await rejects(
      `insert into agent_connections (address, client_id, client_name, refresh_hash) values ('0xABC', $1, 'x', 'h2')`,
      [c],
      'agent_connections_address_lower',
    );
  });

  it('revoked_wallets addresses are lowercase', async () => {
    await rejects(`insert into revoked_wallets (address) values ('0xABCDEF')`, [], 'revoked_wallets_address_lower');
    await expect(db.query(`insert into revoked_wallets (address) values ($1)`, [addr()])).resolves.toBeTruthy();
  });

  it('deleting an OAuth client removes its codes and connections', async () => {
    const c = await client();
    await db.query(
      `insert into oauth_codes (code_hash, client_id, address, redirect_uri, code_challenge, expires_at)
       values ($1, $2, $3, 'https://x.test/cb', 'challenge', now() + interval '5 minutes')`,
      [`code-${c}`, c, addr()],
    );
    await db.query(`insert into agent_connections (address, client_id, client_name, refresh_hash) values ($1, $2, 'x', $3)`, [
      addr(),
      c,
      `refresh-${c}`,
    ]);
    await db.query(`delete from oauth_clients where id = $1`, [c]);
    const codes = await db.query(`select 1 from oauth_codes where client_id = $1`, [c]);
    const conns = await db.query(`select 1 from agent_connections where client_id = $1`, [c]);
    expect(codes.rows).toHaveLength(0);
    expect(conns.rows).toHaveLength(0);
  });
});

describe('account deletion', () => {
  it("deleting a user removes their push tokens, queued pushes, alerts and other personal rows", async () => {
    const u = await user('gone@stokd.app');
    await db.query(`insert into push_tokens (token, user_id, platform) values ($1, $2, 'ios')`, [`tok-${u.id}`, u.id]);
    await db.query(`insert into push_outbox (key, user_id, title, body) values ('k', $1, 't', 'b')`, [u.id]);
    await db.query(`insert into price_alerts (user_id, stock, direction, target) values ($1, '0xs', 'below', 10)`, [u.id]);
    await db.query(`insert into nearby_presence (user_id, lat, lng) values ($1, 1, 2)`, [u.id]);
    await db.query(`insert into portfolio_snapshots (user_id, value, invested) values ($1, 1, 1)`, [u.id]);
    await db.query(`insert into notifications_sent (key, user_id) values ('k', $1)`, [u.id]);
    await db.query(`insert into push_receipts (ticket_id, token, user_id, push_key) values ($1, $2, $3, 'k')`, [
      `ticket-${u.id}`,
      `tok-${u.id}`,
      u.id,
    ]);

    await db.query(`delete from users where id = $1`, [u.id]);

    for (const table of ['push_tokens', 'push_outbox', 'push_receipts', 'price_alerts', 'nearby_presence', 'portfolio_snapshots', 'notifications_sent']) {
      const { rows } = await db.query(`select 1 from ${table} where user_id = $1`, [u.id]);
      expect(rows, table).toHaveLength(0);
    }
  });
});
