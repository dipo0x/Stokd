# Stokd database

Postgres on Render, Drizzle ORM. Schema: `src/db/schema.ts`. Migrations: `drizzle/` (generated with
`pnpm db:generate`, applied with `pnpm db:migrate:prod` on deploy). There is no local database.

## What lives here

1. **Off-chain records**: `users`, auth tables (`auth_nonces`, `email_codes`, `oauth_*`, `agent_*`),
   `push_tokens`, `push_outbox`, `price_alerts`, `nearby_presence`, `portfolio_snapshots`,
   `notifications_sent`, `squad_messages`. These are the only rows that cannot be rebuilt.
2. **Chain read model**: `squads`, `seats`, `boost_*`, `allowance*`, built by the indexer from
   `chain_events`. The contracts are the source of truth; these tables can be truncated and replayed.
   That is why they have no foreign keys to each other or to `users` (a member does not need a Stokd
   profile, and a replay must be able to start part way). Integrity there comes from CHECK constraints
   and the indexer's single transaction per batch.

## Conventions

- **Money**: token amounts are `numeric(78,0)` in base units (USDC = 6 decimals), returned as strings.
  Never `real`/`double precision`. Price-alert targets are `numeric(24,8)` dollars (were `double
  precision` before 0010). `nearby_presence.lat/lng` stay `double precision`: coordinates, not money.
- **Time**: every timestamp is `timestamptz`. Compare and store in UTC; format in the client.
- **Addresses**: lowercased `0x` text, enforced by CHECK where a table owns them (`users`,
  `agent_connections`, `squad_messages.author`).
- **Ids**: see "Primary keys" below before exposing a new one in a URL.
- **Pagination**: keyset only (`WHERE (sort_key, id) < ($1, $2) ORDER BY sort_key DESC, id DESC LIMIT n`).
  No endpoint uses OFFSET; keep it that way.

## Connection pool (`src/db/client.ts`)

| Setting | Value | Env override |
|---|---|---|
| `max` connections per process | 10 | `DB_POOL_MAX` |
| `idle_timeout` | 20 s | |
| `connect_timeout` | 10 s | |
| `max_lifetime` | 30 min | |
| `statement_timeout` | 15 s | `DB_STATEMENT_TIMEOUT_MS` |
| `idle_in_transaction_session_timeout` | 30 s | `DB_IDLE_TX_TIMEOUT_MS` |
| `lock_timeout` | 5 s | `DB_LOCK_TIMEOUT_MS` |

Budget: `DB_POOL_MAX` x (API replicas + 1 worker) must stay well under the server's
`max_connections` (Render's basic-256mb plan allows far fewer than 100: check the plan's limit). Set `STOKD_PROCESS=api|worker` to tell them apart in
`pg_stat_activity.application_name`. Migrations use their own one-connection client
(`src/db/migrate.ts`) with no statement timeout and a 5 s lock timeout, so a migration that cannot get a
lock fails instead of stalling live traffic; re-run it.

## Least privilege: two database roles

The app should not connect as the schema owner. With one role for both, any query the app could be tricked into
running could also `DROP`, `ALTER` or `TRUNCATE` tables. Split them:

| Variable | Role | Can |
|---|---|---|
| `MIGRATION_DATABASE_URL` | the schema owner (`neondb_owner` on Neon) | everything; used only by `src/db/migrate.ts` on start |
| `DATABASE_URL` | `stokd_app` | `SELECT`, `INSERT`, `UPDATE`, `DELETE` on rows; no `UPDATE` on `security_events`; no DDL, no `TRUNCATE`, no roles |

Set it up once:

1. Create the role with SQL, as the owner (`scripts/db-app-role.sql`, steps in its header). Use SQL, not the Neon
   console: roles made in the console join `neon_superuser`. Generate the password with `openssl rand -hex 32` and
   put it straight into Render. Never paste it in chat, a ticket or a commit.
2. In Render, set `MIGRATION_DATABASE_URL` to the current owner URL, then change `DATABASE_URL` to the same URL with
   `stokd_app` and its password.
3. Deploy. Migrations keep running as the owner on every start, and later migrations' tables get the app's grants
   by default (`ALTER DEFAULT PRIVILEGES`).

Checked against Postgres 17: as `stokd_app`, reads and writes work, while `DROP TABLE`, `TRUNCATE`, `ALTER TABLE`,
`CREATE TABLE`, `CREATE ROLE`, `UPDATE security_events` and reading `drizzle.__drizzle_migrations` are all refused.

On the free plan the owner URL still sits in the same environment, because migrations run on start. This split
protects against a steered query (SQL injection), not against someone who can run code on the server. For that,
move migrations to a pre-deploy step or CI on a paid plan, and drop `MIGRATION_DATABASE_URL` from the runtime.

## Migration 0010_db_hardening

Adds indexes for the hot queries, CHECK constraints on amounts and seat counts, a unique email,
foreign keys for the OAuth tables and chat replies, and turns alert prices into `numeric`.
Rollback: `drizzle/0010_db_hardening.down.sql`.

0007 to 0009 are not yet applied in production, so the constraints on `allowance*`, `agent_*`,
`oauth_*` and `squad_messages` land on empty tables. The rest validate existing rows. **Before
deploying, run these read-only checks against production; every one must return 0 rows**, otherwise the
migration fails (and rolls back) on that constraint:

```sql
-- users_email_unique / users_email_lower
select email, count(*) from users where email is not null group by email having count(*) > 1;
select id from users where email <> lower(email);
-- squads / seats
select chain_id, squad_id from squads
 where seats <= 0 or seats_taken < 0 or seats_taken > seats
    or seat_price < 0 or usdc_in < 0 or stock_out < 0;
select chain_id, squad_id, member from seats where amount < 0 or shares < 0;
-- boosts
select chain_id, pool_id from boost_pools
 where rate_bps not between 0 and 10000 or cap_per_buyer < 0 or deposited < 0 or spent < 0 or withdrawn < 0;
select chain_id, pool_id from boost_grants where usdc_spent < 0 or stock_amount < 0;
-- the rest
select id from price_alerts where target <= 0 or target = 'NaN' or triggered_price = 'NaN';
select user_id from portfolio_snapshots where value < 0 or invested < 0;
select email from email_codes where attempts < 0;
```

Lock impact: every statement takes a short `ACCESS EXCLUSIVE` lock on its table (CREATE INDEX takes a
`SHARE` lock: reads continue, writes wait). The tables are small, so this is seconds. If `users` or
`seats` grow past a few million rows, build new indexes by hand with `CREATE INDEX CONCURRENTLY` first
(drizzle runs migrations inside a transaction, where CONCURRENTLY is not allowed), then let the
migration's `CREATE INDEX` be replaced by `CREATE INDEX IF NOT EXISTS` in a hand-edited, not yet applied
migration.

## Migration 0011_session_revocation_push_outbox

- `users.sessions_valid_after timestamptz null`: session JWTs whose `iat` is before it are rejected by
  `requireAuth` (`src/auth/session.ts`). Set to `now()` by `POST /v1/auth/logout` (sign out everywhere).
  Null means every unexpired session is valid. A wallet with no `users` row has no cutoff; its sessions
  run to expiry (unless the account was erased: see `revoked_wallets`, Migration 0012). The value is cached per address for 60 s (Redis key `stokd:v2:session-cutoff:<address>`)
  and the key is deleted on every change; a Redis error falls through to the database, a database error
  fails the request (500), never lets it through. To sign someone out by hand:
  `update users set sessions_valid_after = now() where address = $1;` (takes effect within 60 s, or at
  once after `DEL stokd:v2:session-cutoff:<address>` in Redis).
- `push_outbox`: pushes claimed for sending and not yet delivered (see `src/push/expo.ts`). Primary key
  `(key, user_id)`, cascades from `users`. A row is deleted once Expo accepts the push for one of the
  user's devices (the pair then goes to `notifications_sent`); a transient failure is retried by the
  worker up to 3 sends; rows that gave up stay for 7 days so a re-indexed event can't resend them.

Additive only (a nullable column and a new table), so it validates nothing and takes only brief locks.
Its journal `when` is set after 0009's (which is in the future relative to when 0010/0011 were
generated), because the migrator only applies migrations newer than the latest one recorded.
Rollback: `drizzle/0011_session_revocation_push_outbox.down.sql`.

### Testing migrations without a database

`pnpm test:db` runs `test/db/*.test.ts` against PGlite (Postgres compiled to WASM, in process; no server,
no Docker, never reads `DATABASE_URL`). It applies every migration in journal order, rolls 0010 onward
back with their `.down.sql` and re-applies them (the schema must come back identical), and checks that
the constraints and cascades reject or clean up what they should. PGlite has one connection, so the
seat-race test proves the conditional `UPDATE ... WHERE seats_taken < seats` guard, not real lock
contention. Every new migration from 0010 on needs a `.down.sql`, or the test fails.

### Rolling back a migration

Drizzle has no down migrations. For each migration added from 0010 on, a `NNNN_name.down.sql` sits next
to it. To roll back:

1. Take a backup (below).
2. `psql "$DATABASE_URL" -f drizzle/0010_db_hardening.down.sql`
3. `delete from drizzle.__drizzle_migrations where created_at = <the "when" of 0010 in meta/_journal.json>;`
4. Deploy code that matches the old schema (revert the schema change and remove the 0010 entry from
   `meta/_journal.json` and its snapshot), or the next deploy re-applies it.

Never edit a migration that has been applied anywhere; add a new one.

## Migration 0012_revoked_wallets

- `revoked_wallets (address text primary key, revoked_at timestamptz not null default now())`, with a
  lowercase check on `address`. Written by account erasure in the same transaction that deletes the
  `users` row, because the session cutoff on `users` goes with the row. `requireAuth`'s cutoff is now the
  later of `users.sessions_valid_after` and `revoked_wallets.revoked_at` (same 60 s strict cache, same
  Redis key, dropped after the erasure commits). Tokens issued before the erasure are rejected; a fresh
  SIWE sign-in afterwards has a later `iat` and works. A second erasure of the same wallet (it signed up
  again) moves `revoked_at` forward. Rows hold only a public address and a time and are never swept.

Additive only (a new table). Journal `when` is 1795000000600, after 0011's.
Rollback: `drizzle/0012_revoked_wallets.down.sql` (roll the code back first: `requireAuth` reads this
table and fails closed while it is missing).

## Primary keys and what URLs expose

| Table | Key | In a URL / response | Enumerable? |
|---|---|---|---|
| users | uuid v4 | `id` in `/v1/me`, unsubscribe tokens (HMAC-signed) | No |
| price_alerts | uuid v4 | `DELETE /v1/alerts/:id` (also scoped by owner) | No |
| agent_connections | uuid v4 | `DELETE /v1/me/agents/:id` (also scoped by owner) | No |
| squads, boost_pools, allowances, allowance_requests | on-chain sequential ids | `/v1/squads/:id`, `/v1/allowances/:grantId` | Yes, but they are public on chain anyway. Allowance reads check the caller is sponsor or member. |
| squad_messages | bigserial | message `id`, `after` cursor | Reveals the global message count across all squads (a volume signal, not data). Reads are gated by membership. Acceptable; switch to a per-squad sequence or UUIDv7 only if chat volume becomes sensitive. |
| oauth_clients | random `stk_…` | client_id | No |

No change was needed: no serial id grants access by itself.

## Account deletion and GDPR

Deletion is automated (`src/routes/account.ts`, `src/account/erase.ts`):

1. `POST /v1/me/delete-request` (signed in, 2 per hour) emails the account's verified address a link to
   `GET /v1/account/delete?t=…`. The token is `base64url(user id).exp.HMAC-SHA256(JWT_SECRET,
   "acct-delete:v1:<id>:<exp>:<address>:<email>")`, valid 24 hours, compared in constant time. It stops
   working once used (the users row it names is gone, and a new account gets a new id) or if the
   account's email changes. Rotating `JWT_SECRET` voids every outstanding link.
2. The GET only shows a confirm page (plain HTML, no script, CSP `default-src 'none'; style-src
   'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`, `no-store`), so mail
   scanners that follow links delete nothing. Its button form-POSTs the token to `POST /v1/account/delete`.
3. The POST (10 per minute per IP, like the GET) runs the erasure below in one transaction, with the
   users row locked `FOR UPDATE` so two confirmations erase once. It logs `account erased` with the user
   id only. The `t` query parameter is redacted from request logs.

Accounts with no verified email get a 422 from step 1 and are erased by hand with the script below,
which stays the fallback (also for support requests, or if email is switched off).

Design notes:

- **Hard delete the profile, keep nothing that names the person.** Off-chain personal data is small
  and already cascades from `users.id`: `push_tokens`, `push_outbox`, `price_alerts`, `nearby_presence`,
  `portfolio_snapshots`, `notifications_sent` (all `ON DELETE CASCADE`). A soft delete (a `deleted_at`
  flag) would keep the email and handle, which is exactly what erasure must remove, and every query
  would need a filter.
- **Rows keyed by wallet address, not `users.id`, are not cascaded** and are deleted in the same
  transaction: `agent_connections` and `agent_limits` (by address), `email_codes` (by email),
  `oauth_codes` (by address). Agent (MCP) tokens die with their `agent_connections` row (looked up on
  every call). `squad_messages.author` is the address: the person's messages become
  `author = null, kind = 'system', body = 'Message removed'` (the `squad_messages_author_kind` check
  requires both together).
- **The chain read model stays.** Seats, squads, boosts and allowances mirror a public blockchain; they
  are not erasable and are not linked to the profile once the `users` row is gone (no handle, no email).
  Say so in the privacy policy.
- **Sessions are revoked first, and the revocation outlives the row:** `users.sessions_valid_after` is
  set and `revoked_wallets` gets `(address, now())` in the same transaction (Migration 0012), then the
  cached cutoff is dropped after commit. Old tokens stop working at once (at most 60 s if the process
  died between commit and the cache drop); signing in afresh with the wallet works.
- Manual erasure runbook (fallback; one transaction, the same steps the endpoint runs):

```sql
begin;
update users set sessions_valid_after = now() where address = $1;
insert into revoked_wallets (address, revoked_at) values ($1, now())
  on conflict (address) do update set revoked_at = excluded.revoked_at;
delete from agent_connections where address = $1;
delete from agent_limits where address = $1;
delete from oauth_codes where address = $1;
delete from email_codes where email = (select email from users where address = $1);
update squad_messages set author = null, kind = 'system', body = 'Message removed' where author = $1;
delete from users where address = $1;   -- cascades the rest (push_tokens, push_outbox, ...)
commit;
```

- After a manual erasure, `DEL stokd:v2:session-cutoff:<address>` in Redis so the cutoff applies at
  once instead of within 60 s.

- Backups still hold the person for the retention window; document that window (e.g. 30 days) in the
  privacy policy rather than editing backups.

## Backups, restore testing and point-in-time recovery (Render)

Nothing here has been changed in Render beyond the defaults; these are the settings to turn on.

1. **Managed backups** (Render dashboard, stokd-db, Recovery tab): paid databases keep daily logical backups and
   point-in-time recovery for the plan's retention window, restorable into a new database from that tab.
2. **Logical off-site backup**: a small Render cron job running nightly
   `pg_dump --format=custom --no-owner "$DATABASE_URL"` to object storage (S3/R2) with 30-day lifecycle
   expiry. This survives losing the Render workspace and lets you restore a single table.
3. **Point-in-time recovery**: included on Render's paid Postgres plans (retention depends on the plan). Check the
   Recovery tab shows it enabled. The chain read model can always be rebuilt from the contracts,
   so what PITR protects is users, auth, alerts, snapshots and chat.
4. **Test a restore every month** (and before any risky migration):
   - Create a new, empty Postgres service as a separate Render database (never production).
   - `pg_restore --no-owner --dbname "$RESTORE_URL" latest.dump` (or restore a volume backup into it).
   - Check: `select count(*) from users;` matches production within a day's growth;
     `select max(created_at) from users;` is the backup time; `select * from drizzle.__drizzle_migrations
     order by created_at desc limit 1;` is the latest migration.
   - Point a staging API at it (`DATABASE_URL=$RESTORE_URL`) and call `/v1/health` and `/v1/stats`.
   - Write down how long the restore took (your real RTO) and delete the environment.
