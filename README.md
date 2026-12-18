# Stokd

Buy tokenized stocks together with your people, on Base. Built for Base Stocks Maxxing Season.

Tokenized stocks track a company's price. They give no ownership or voting rights in the company,
and nothing here is investment advice.

## Layout

| Path | What it is |
| --- | --- |
| `apps/mobile` | Expo app (iOS and Android): onboarding, Base Account passkey sign-in, squads |
| `apps/backend` | Node API and chain worker: SIWE sessions, profiles, squad and boost read model, paymaster proxy |
| `tools/expo` | Lets `npx expo …` run from the repo root by forwarding to the app's Expo CLI |

## Run it

Needs Node 22+ and pnpm 10. The database is the hosted Render Postgres; no Docker.

```bash
pnpm install
cp apps/backend/.env.example apps/backend/.env   # then set JWT_SECRET (openssl rand -hex 32) and DATABASE_URL (the Render Postgres external connection string)
pnpm db:migrate
pnpm dev        # API on :4000 and the worker
pnpm mobile     # Expo dev server; open it in Expo Go
```

The app finds the API on the machine running Metro, port 4000. Set `EXPO_PUBLIC_API_URL` to point it elsewhere.

| Command | Does |
| --- | --- |
| `pnpm dev` | Starts Postgres, then the API and worker with reload |
| `pnpm api` / `pnpm worker` | One backend process |
| `pnpm mobile` | Expo dev server (`npx expo start` from the root does the same, via `tools/expo`) |
| `pnpm typecheck` | Typechecks every app |
| `pnpm db:migrate` / `pnpm db:generate` / `pnpm db:studio` | Drizzle migrations and studio |
