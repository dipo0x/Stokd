-- A least-privilege Postgres role for the running app (DATABASE_URL), separate from the schema owner that runs
-- migrations (MIGRATION_DATABASE_URL). The app can read and write rows and nothing else: no CREATE, ALTER, DROP or
-- TRUNCATE, and no UPDATE on the account activity log. If a bug ever lets someone steer a query, the schema and
-- the log survive it.
--
-- Run it once, as the schema owner (on Neon: neondb_owner), in the Neon SQL Editor or with psql:
--   psql "$MIGRATION_DATABASE_URL" -v app_password="$(openssl rand -hex 32)" -f scripts/db-app-role.sql
-- In the SQL Editor, replace :'app_password' with a long random password (openssl rand -hex 32) in the first line.
-- Never paste the password into chat, a ticket or a commit: it goes straight into Render's DATABASE_URL.
--
-- Create the role here, with SQL, not in the Neon console: console-made roles join neon_superuser, which can
-- create roles and databases, the opposite of what this is for.
--
-- Then in Render: MIGRATION_DATABASE_URL = the current owner URL, DATABASE_URL = the same URL with
-- stokd_app:<password> as its user and password. Migrations keep running as the owner on every start; the app
-- connects as stokd_app.

CREATE ROLE stokd_app WITH LOGIN PASSWORD :'app_password' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;

GRANT CONNECT ON DATABASE neondb TO stokd_app;
GRANT USAGE ON SCHEMA public TO stokd_app;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO stokd_app;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO stokd_app;

-- Tables and sequences later migrations create (as the owner) get the same grants.
ALTER DEFAULT PRIVILEGES FOR ROLE CURRENT_USER IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO stokd_app;
ALTER DEFAULT PRIVILEGES FOR ROLE CURRENT_USER IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO stokd_app;

-- The account activity log is append-only for the app as well as by its trigger.
REVOKE UPDATE ON security_events FROM stokd_app;

-- The app never needs the migrator's bookkeeping.
REVOKE ALL ON ALL TABLES IN SCHEMA drizzle FROM stokd_app;
