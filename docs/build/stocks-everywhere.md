# Build brief: every stock buyable, priced and verifiable

Shared brief for the five parallel workstreams. Read all of it before writing code. Research behind it:
`reports/Buying illiquid stocks on Base.md` and the notes in `research_notes/Buying illiquid stocks on Base/`.

## The product in one paragraph

Coinbase lists 415 stock tokens on Base. 325 have never been minted (total supply 0): nobody can buy them on
Base. Of the 90 that exist, about 33 have a pool DexScreener sees; KyberSwap can route many more. For a stock
with no market on Base, Stokd offers a 1:1 backed equivalent from another issuer on Solana (Ondo via Jupiter,
Backpack or a liquid xStock via Relay), paid in USDC on Base, with a receipt attested on Base. Every page shows
a real price with its source, and real created/redeemed flows where tokens exist. US persons can never trade.

## Hard rules (from the user; never break)

- **Mobile and web parity.** Anything built in `apps/mobile` is built in `apps/web` in the same pass, and the reverse.
- **No fake, seeded or placeholder data.** Real figures only, each labelled with its source and time. If a source has nothing, show nothing (or an honest empty state), never zeros that look like data.
- **Mainnet only** (Base 8453, Solana mainnet). No testnets.
- **Sleek icons only.** Reuse the existing icon sets (`apps/web/src/components/Icon.tsx`, the mobile equivalents). No emoji, no generic clip-art.
- **Ask, don't omit.** If something in your scope can't be done, finish the rest and report it clearly. Never silently drop it.
- **Never commit, never push, never run migrations, never run anything that sends a transaction.** Read-only API calls and `eth_call` simulations are fine.
- **Never print, request or hard-code secrets or private keys.** New secrets are env vars, documented in `apps/backend/.env.example` with an empty value.
- **No new paid services, no API keys we don't already have**, unless the research says a keyless path doesn't exist (then report it).
- Copy is plain, short, and never "vibe coded". All user-facing strings go through i18n (`apps/mobile/src/lib/i18n/en/*.ts`, `apps/web/src/lib/i18n/en-*.ts`). English only; other locales fall back.

## Foundation already in place (do not redo)

- **Migration `apps/backend/drizzle/0017_stocks_everywhere.sql`** (not yet applied to the DB; the user will run it):
  - `users.not_us_person_at`
  - `stocks.total_supply` (whole tokens, numeric), `stocks.multiplier`, `stocks.isin`, `stocks.first_mint_at` (filled by `market/sync.ts`)
  - `stock_supply` (chain_id, address, at, supply): supply snapshots
  - `stock_flows` (chain_id, tx_hash, log_index, address, kind created|redeemed, wallet, amount, block_number, block_time)
  - `xstock_orders` + `route` (relay|ondo), `issuer` (xstocks|backpack|ondo), `stage`, `origin` (phone|web), `jupiter` jsonb, `attestation_uid`
  - Schema in `apps/backend/src/db/schema.ts` (`stockSupply`, `stockFlows`, new columns). If you need another column, add it to schema.ts AND write the next migration `0018_<name>.sql` + `.down.sql` + journal entry (idx 18, when 1795000001200; the next one 19 / 1795000001300). Coordinate: re-read the journal right before you edit it.
- **`apps/backend/src/geo/eligibility.ts`**: `assertCanTrade(req, route)` and `eligibility(req)`. Routes: `base | squads | xstocks | backpack | ondo | agents`. **Every new endpoint that quotes-for-execution, builds calls, or records a trade must call `await assertCanTrade(req, '<route>')` first.**
- **The stock list (`buildStockList` in `apps/backend/src/routes/squads.ts`)** is now composed from three providers, each owned by one workstream:
  - `src/market/routable.ts` → `baseRoutes()` (Buy on Base)
  - `src/market/prices.ts` → `listPrices()` and `referencePrice()` (Prices and flows)
  - `src/equivalents/index.ts` → `equivalents()` and `pickEquivalent()` (Equivalents)
- Each list item now has: `state: 'base' | 'equivalent' | 'issued' | 'not_issued'`, `supply` (number|null), `multiplier`, `isin`, `equivalent` (Equivalent|null), `price` (with `source`), plus the old fields (`market`, `chain`, `xstock`, `buyable`). Keep the old fields working; the apps use them.

## Ownership (stay inside your lane)

| Workstream | Owns (create/edit freely) | Touches lightly (small, re-read-before-edit insertions only) |
|---|---|---|
| A. US restriction | `geo/`, residence + eligibility routes, residence UI in both apps, 451 handling in both API clients | Existing trade endpoints (one `assertCanTrade` line each), onboarding, settings |
| B. Buy on Base | `market/routable.ts`, `market/swap.ts`, `routes/trade.ts`, both `swapGuard.ts`, Base buy UI, list state labels | `squads.ts` list builder (only if needed), stock page headers |
| C. Prices and flows | `market/prices.ts`, new `market/nasdaq.ts`, `market/flows.ts`, chart/detail price parts, flow + price UI | `market/sync.ts` cadence, `routes/market.ts`, stock pages |
| D. Equivalents | `equivalents/`, `xstocks/`, Ondo/Jupiter route, Solana tx signing on mobile, web→phone hand-off, equivalent buy UIs | stock pages, home/stocks screens |
| E. Receipts | `receipts/` (EAS), attestation worker, receipt UI component in both apps | done-states of equivalent buy UIs, activity rows |

Shared files several of you will touch: `apps/mobile/src/lib/api.ts`, `apps/web/src/lib/api.ts`, i18n `en` files, `server.ts`/`api.ts` (route/worker registration), the stock detail screens (`apps/mobile/src/features/stocks/StockDetail.tsx`, `apps/web/src/app/(app)/stocks/[address]/page.tsx`). Rules for shared files: **re-read the exact region immediately before each edit, make the smallest insertion possible (append functions/types/keys, don't reorder or reformat), and never revert or rewrite someone else's lines.** Put new UI in new component files and insert one line into the screen.

## Verification each workstream must run before reporting

- `pnpm -C apps/backend typecheck` and `pnpm -C apps/backend test`
- `pnpm -C apps/web typecheck`
- `pnpm -C apps/mobile typecheck`
- Unit tests for any pure logic you add (backend vitest in `apps/backend/test/unit/`; mobile jest in `apps/mobile/src/lib/__tests__/`).
- Live read-only checks of every external API you integrate (curl), with the result in your report.
- Errors you see in files outside your lane may come from another workstream mid-edit: re-run once before reporting, and report rather than "fix" someone else's code.

The local backend may be running (`localhost:4000`) against a database that does not have migration 0017 yet, so endpoints touching new columns will fail locally until the user migrates. Don't try to migrate; test pure logic with unit tests and external APIs with curl.

## Report back

What you built (files), what you verified and how, what is untested, anything you could not do and why, new env vars, and any manual step the user must take.
