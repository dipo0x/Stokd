# Stokd backend

The small Node service from the PRD. It holds no user funds and no private keys for users.

| Process | Entry | What it does |
| --- | --- | --- |
| API | `src/api.ts` | SIWE sign-in, profiles and handles, squad/boost read endpoints, sponsor stats, live counter, ERC-7677 paymaster proxy |
| Worker | `src/worker.ts` | Indexes Squad + Boost events into Postgres, sends push (one seat left, squad filled, boost unlocked) |

Postgres keeps profiles plus a read model of chain events. `chain_events` stores every raw log,
so the squad and boost tables can be rebuilt by replaying it.

## Run it

From the repo root (see the root README for the whole workspace):

```bash
cp apps/backend/.env.example apps/backend/.env   # then set JWT_SECRET (openssl rand -hex 32) and DATABASE_URL (the Render Postgres external connection string)
pnpm install
pnpm db:migrate
pnpm dev                        # API on :4000 and the worker (idles until contract addresses are set)
```

`pnpm api` or `pnpm worker` runs just one of them.

Schema changes: edit `src/db/schema.ts`, then `pnpm db:generate` and `pnpm db:migrate`.

## API

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| GET | `/health` | | DB ping |
| GET | `/v1/auth/nonce` | | SIWE nonce, 10 min TTL, single use. With `?address=0x…` it also returns the `message` to sign |
| POST | `/v1/auth/verify` | | `{ message, signature }` → `{ token, address, user }`; `user: null` means show the profile step |
| POST | `/v1/auth/dev` | | **Dev only** (`DEV_AUTH=true`, refused in production). `{ address? }` → same shape as verify, no signature. Stands in for the passkey until the app carries Base Account |
| GET | `/v1/handles/:handle` | | `{ valid, available }` for the profile screen |
| GET | `/v1/me` | Bearer | 404 `no_profile` until the profile is created |
| PUT | `/v1/me` | Bearer | `{ handle, avatar, country }`; `avatar` is `pfp-01`…`pfp-07`; 409 `handle_taken`, 403 `region_unavailable` (US) |
| POST | `/v1/me/push-tokens` | Bearer | `{ token, platform }` Expo push token |
| DELETE | `/v1/me/push-tokens/:token` | Bearer | |
| GET | `/v1/users?q=` | | Handle prefix search |
| GET | `/v1/users/:handle` | | Public profile |
| GET | `/v1/stocks` | | Listed stocks for the current chain |
| GET | `/v1/squads` | | `status`, `stock`, `member`, `creator`, `before`, `limit`. Open feed sorts closest to full first |
| GET | `/v1/squads/:id` | | Squad plus members joined to profiles |
| GET | `/v1/wallets/:address/boosts` | | Boost vault |
| GET | `/v1/sponsors/:address/pools` | | Spend, buyers, cost per real buyer |
| GET | `/v1/stats` | | Marketing site counter |
| POST | `/v1/paymaster` | | ERC-7677 proxy to CDP; only sponsors calls to Squad, Boost and USDC approvals to them |

Amounts are strings in token base units (USDC has 6 decimals).

## Not done yet

- **Passkey sign-in.** The app signs in through `POST /v1/auth/dev` until Base Account is in the dev build.
  Then switch it to `/v1/auth/nonce` + `/v1/auth/verify` and drop `DEV_AUTH` from `.env`.
- **Contract ABIs are drafts.** `src/chain/abi.ts` is written from the PRD's function tables. Swap in the
  Foundry ABIs once the contracts exist, and the indexer's typed `switch` will flag every event that changed.
- **Sponsor-side signing** with a CDP server wallet is not built yet.
- **Stocks** are not seeded. They are synced from Coinbase's Tokenized Stocks API (`pnpm db:sync-stocks`).
- **Chainlink NAV prices, Paycrest on-ramp webhooks** and **Expo push receipt cleanup** are still to come.
- **Geogate** only checks the country the user declares. Add an IP check before mainnet.
- **Rate limiting** on auth and the paymaster.

## Deploy (Render)

Live API: https://api.stokdapp.xyz (check `/health`).

`render.yaml` at the repo root is the free-tier Blueprint: one web service, `stokd-api`, that runs the API and the worker
together (`src/all.ts`, `pnpm start:all`), plus a free Key Value, `stokd-redis`. Postgres is not in it: Render's free
Postgres is deleted after 30 days, so use a permanent free one (for example Neon, with the direct, non-pooled
connection string, since the pool sets startup parameters) and paste it into `DATABASE_URL`. It builds from this repo's
`main` branch,
so every push to `main` that touches `apps/backend/**`, the lockfile or `patches/**` redeploys it.

Free web services sleep after 15 minutes without traffic, which pauses the worker too. Point an uptime monitor at
`/health` every 5 minutes. Move to the `starter` plan, with a separate `worker` service, when that stops being enough.

- Build: `pnpm install --frozen-lockfile --prod=false --filter @stokd/backend... && pnpm --filter @stokd/backend build`
- Each start runs `pnpm --filter @stokd/backend db:migrate:prod` first (free plans have no pre-deploy step), then
  `start:all`; the service is health checked on `/health`. On paid plans, split them: `start` and `start:worker`.
- Production has `NODE_ENV=production`, so `DEV_AUTH` is refused and `/v1/auth/dev` does not exist. Sign in with the wallet signature flow.
- Variables live in Render, not in git: the shared ones are in the `stokd-backend-shared` group used by both services.
- Behind Render's proxy, check that `TRUST_PROXY_HOPS` (default 1) gives the real client IP in the logs; adjust if not.
- To go live with contracts, set `SQUAD_ADDRESS`, `BOOST_ADDRESS`, `USDC_ADDRESS` and `INDEXER_START_BLOCK` on `api`.
  Set `CDP_PAYMASTER_URL` for sponsored gas.
