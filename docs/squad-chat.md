# Squad chat with Stokd

Inside a squad, anyone in it can start a conversation with Stokd (the AI) and everyone else in the squad
follows the same thread live: they see the question, Stokd's answer, any stock mix it proposes, and can
reply or ask follow-ups. One shared thread per squad. Stokd only talks; it never trades. Any buy still
goes through the person's own wallet.

This file is the contract between the backend, mobile and web workstreams.

## Who can read and write

- Readers and writers: the squad's creator and anyone who holds a seat (`seats` table, not refunded).
  Everyone else gets 403 `not_in_squad`. Auth is the normal Bearer session (`requireAuth`).
- A squad that is filled or refunded keeps its chat readable; posting stays open for 7 days after the
  deadline, then 409 `chat_closed`.

## Backend (apps/backend)

Table `squad_messages` (migration 0008):

```
chain_id   integer  not null
squad_id   numeric(78,0) not null
id         bigserial primary key
author     text null              -- lowercased wallet address; null for Stokd
kind       text not null          -- 'text' | 'stokd' | 'system'
body       text not null          -- max 1000 chars for people
mix        jsonb null             -- same shape as Ask Stokd's Mix (routes/ask.ts) when Stokd proposes one
reply_to   bigint null            -- message id Stokd is answering
created_at timestamptz not null default now()
index (chain_id, squad_id, id)
```

Routes:

- `GET /v1/squads/:squadId/chat?after=<id>` → `{ messages: ChatMessage[], members: PublicUser[] }`, oldest
  first, at most 100. `after` returns only newer ones (clients poll every 4 s while the screen is open).
- `POST /v1/squads/:squadId/chat` body `{ text: string, askStokd?: boolean }` → `{ messages: ChatMessage[] }`
  (the stored message, plus Stokd's reply when asked). Stokd is asked when `askStokd` is true or the text
  starts with `@stokd` (case-insensitive). Rate limit 20 per minute per IP.

```ts
type ChatMessage = {
  id: string;
  kind: 'text' | 'stokd' | 'system';
  author: { address: string; handle: string | null; avatar: string | null } | null;   // null for Stokd and system
  body: string;
  mix: Mix | null;        // Mix as returned by POST /v1/ask
  replyTo: string | null;
  createdAt: string;
};
```

Stokd's reply: reuse the model, client, catalogue and validation from `src/routes/ask.ts` (refactor the
shared parts into a module, e.g. `src/ai/stokd.ts`, rather than copying). Context sent to the model: the
squad (stock, seat price, seats taken / total, deadline, status), the stock's live price and 24h move, the
member handles, and the last 20 messages. Output is structured: `{ body: string, mix: Mix | null }`. Only
propose a mix when the person asks for one; otherwise answer in two to five plain sentences. Same tone
rules as Ask Stokd: calm, specific, no advice language, no promises. If `ANTHROPIC_API_KEY` is missing,
store a `system` message "Stokd isn't switched on for this server yet." instead of failing.

Pushes (through `notifyUsers`, deduped and throttled to one per squad per member per 2 minutes): to every
other member when someone posts, title "@handle in the NVDA squad", body the first 80 chars.

## Mobile (apps/mobile)

- `lib/api.ts`: `fetchSquadChat(squadId, after?)`, `postSquadChat(squadId, text, askStokd)`, types above.
- `features/squads/SquadChat.tsx`: the thread inside `SquadDetail` (a "Squad chat" section with the last
  few messages and "Open chat"), and a full-screen chat at `/squad/[id]/chat`: bubbles (yours right,
  others left with avatar and handle, Stokd left with the sparkles mark and a soft gold tint), Stokd's
  mixes rendered as the same mix card as Ask Stokd with a "Review and buy" button that opens
  `features/ask/ReviewMix`, a composer with an "Ask Stokd" toggle chip, and starter chips when the
  thread is empty ("Is now a good time for this squad?", "What moved NVDA today?", "Suggest a mix for
  the rest of our budget"). Poll every 4 s while focused. Haptics on send. Match the current look
  (see `features/ask/AskScreen.tsx`).
- Push tap with data `{ kind: 'squad_chat', squadId }` opens the chat (see `lib/push.ts`).

## Web (apps/web)

- `lib/api.ts`: `squadChat`, `postSquadChat`.
- Squad page `(app)/squads/[id]`: a chat panel on the right (or below on narrow screens) with the same
  behaviour: thread, Stokd bubbles with mix cards, composer with an "Ask Stokd" toggle, 4 s polling.
  Only rendered for members; others see "Join the squad to see its chat".

## Rules

No fake data. Every message is real and stored. Copy is calm, no exclamation marks. Tokenized stocks
track a price and give no ownership; Stokd's words are not advice.
