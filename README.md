# TableMate

An AI-powered restaurant waiter built with TypeScript, Node.js, the Vercel AI
SDK, Google Gemini, and grammY. A customer talks to it in natural language to
explore a menu, get recommendations, manage a cart, and place an order after
explicit confirmation through the terminal or a Telegram bot. A customer-facing
Next.js web app renders the same backend restaurant profile and menu over the HTTP
API, offers an interactive chat with the same waiter, and provides authoritative
cart and order views; confirmation itself stays in the chat.

## Development status

**Milestones 01–19 are implemented** (01–13, 14–16 persistence and knowledge,
and 17–19 retrieval and evaluation). Customer conversation sessions and message
history are persisted in PostgreSQL through Prisma, the multi-restaurant knowledge
management base is implemented, published documents can be ingested into pgvector,
and retrieval plus answers can be evaluated repeatably. The Gemini-backed TableMate
waiter has session-scoped conversation history, deterministic cart and order
services, session-bound tools, an application-owned order approval flow, an
interactive terminal experience, a Telegram long-polling adapter with per-user
sessions, and end-to-end MVP integration coverage.
Restaurant profiles, categories, documents, ingestion state, and embedded chunks
are stored in PostgreSQL with tenant isolation and a repeatable seed. A
restaurant-scoped semantic retrieval service over those vectors is exposed to the
agent through the read-only `search_restaurant_knowledge` tool, with the
restaurant fixed by trusted configuration. An isolated evaluation harness measures
retrieval and grounded-answer quality with a versioned dataset, deterministic
checks, and comparable reports. Cart, draft, approval, and order state remain in
memory. Payment processing is not implemented.

A customer-facing web app over an HTTP API is implemented for menu browsing,
interactive chat, the cart, and order status. Milestones 1A
(documentation and ADRs), 1B (npm workspaces, `packages/contracts`, and a
Fastify API foundation), 1C (signed-cookie guest identity and server-side session
management), 1D (guest conversation turn and projected history endpoints), and 1E
(guest cart CRUD and order read endpoints) are implemented. The next confirmation
step remains a normal conversation turn: there is no confirmation endpoint.
Milestone 2A (customer web frontend foundation), Milestone 2B (customer web
chat), and Milestone 2C (customer web cart and order experience) are also
implemented: a Next.js 16 App Router app in `apps/customer-web` renders the
restaurant profile and menu, a dedicated `/chat` page sends turns to the existing
conversation API and renders the server-backed history, and a `/cart` page plus
`/orders/[orderId]` page show backend quantities, prices, totals, pending-order
state, and confirmed or cancelled status through a same-origin server-side proxy
with loading, empty, pending, stale-draft, and safe error states. Confirmation
remains a `yes`/`no` chat turn. Milestone 2D adds a security and documentation
audit with baseline response hardening, and Milestone 1G adds the customer API
admission controls: exact `Origin`/`Sec-Fetch-Site` validation for state-changing
requests, per-guest and per-peer token-bucket rate limiting, and a bounded chat
turn queue. Customer Experience 3A adds backend-authored presentation blocks to
the web chat: menu cards, collections, dish details, notices, suggested replies,
and inline cart and order summaries. The model remains prose-only, blocks are
persisted alongside assistant messages, and plain-text channels ignore them.
The remaining work is tracked in `docs/IMPLEMENTATION_PLAN.md`, with decisions in
ADR-035–ADR-051.

Implemented; automated test coverage is in place:

- strict TypeScript with ESM and separate typecheck/build configurations,
- npm scripts for development, Telegram development, the HTTP API, the customer
  web app, build, start, typecheck, and tests,
- Vitest with a Node environment and deterministic AI SDK mock models,
- environment loading and validation with Zod, including `DATABASE_URL`,
- PostgreSQL persistence through Prisma 7 for customers, conversation sessions,
  ordered AI SDK messages (including tool calls and tool results), and optional
  assistant presentation blocks in nullable JSONB,
- a multi-restaurant knowledge management base with restaurant profiles,
  per-restaurant categories, knowledge documents, tenant-scoped services, a
  composite category foreign key, and repeatable seed data for two demo
  restaurants,
- a deterministic RAG ingestion pipeline that normalizes published documents,
  chunks them with bounded overlap, embeds them with `gemini-embedding-001` at
  1536 dimensions, validates and L2-normalizes the vectors, and activates
  immutable versions in a pgvector-backed chunk table with an HNSW cosine index,
- versioned ingestion state with skip-on-unchanged-content, forced reprocessing,
  bounded retries and timeouts, safe failure codes, stale-run takeover, and
  tenant-scoped chunk reads,
- a reusable, restaurant-scoped semantic retrieval service that validates a
  query and options, embeds the query with the `RETRIEVAL_QUERY` task type,
  searches active published chunks with pgvector cosine distance, applies
  bounded top-K and a minimum similarity, supports category and allowlisted
  exact-match metadata filters, and returns structured cited results,
- a read-only `search_restaurant_knowledge` agent tool that accepts only a
  bounded query and optional category key, uses a trusted configured restaurant
  ID, treats retrieved text as untrusted reference data, and maps retrieval
  failures to safe tool errors,
- an isolated RAG evaluation harness with a 68-question versioned dataset across
  two demo restaurants, deterministic retrieval metrics (Precision@K, Recall@K,
  MRR, hit rate, tenant violations, false positives), deterministic answer checks
  (completeness, correctness, faithfulness, groundedness, hallucination,
  appropriate uncertainty), an optional advisory judge, and JSON/Markdown reports,
- a structured JSON-lines logger with redaction,
- a terminal REPL with a generated customer session, `/help` and `/exit`,
  Ctrl+C/EOF handling, and safe model-error messages,
- domain types and Zod validation schemas for menu items, dietary and customer
  preferences, cart views, order drafts, and orders,
- a domain error taxonomy with customer-safe messages,
- a validated, frozen mock menu with 23 BDT-priced items across starters, mains,
  desserts, and drinks,
- a deterministic menu service for listing, filtering, and retrieving items by
  category, budget, spicy/vegetarian preference, excluded ingredients, text
  query, and availability,
- a PostgreSQL-backed `ConversationSessionStore` that isolates Vercel AI SDK
  message history by customer session, and a deterministic `CartService` that
  stores session-keyed item quantities, checks availability and stock, and
  derives prices and totals from `MenuService`,
- menu and cart agent tools built with the Vercel AI SDK `tool()` API, each
  validating input with Zod and returning the shared `{ ok, data }` or
  `{ ok, error }` envelope. Cart ownership comes from trusted application
  context; model arguments cannot contain session IDs or prices.
- a single `TableMate Restaurant Waiter` agent with menu, cart, and order
  instructions, a safe tool-loop runner configured through `GEMINI_MODEL`, and mocked
  tests for menu retrieval, recommendations, availability, allergen filtering,
  clarification, tool errors, and unregistered tools.
- backend-authored presentation blocks derived deterministically from validated
  tool results and approval state, plus a strict `offer_reply_choices` tool for
  one to four suggested customer replies. Blocks cover food cards, menu
  collections, dish details, notices, suggested replies, and inline cart/order
  summaries; the model never emits markup or block data, a pending order replaces
  any cart summary with one authoritative order summary and application-owned
  Confirm/Cancel choices, and failed or max-step turns emit no blocks.
- immutable order snapshots with session-bound draft, validation, confirmation,
  cancellation, and cart-clear behavior; no model-callable confirmation tool.
- plain-text cart panels formatted from backend prices and totals, plus an
  application-rendered order summary with an exact confirmation prompt.
- deterministic full-MVP integration tests covering recommendations, cart
  changes, order lifecycle transitions, rejection, confirmation, duplicate
  confirmation, concurrent customer sessions, availability changes, and safe
  error handling with mocked models only.
- a grammY Telegram adapter with private-text handling, `/start`, `/help`, and
  `/reset`, per-Telegram-user session mapping, serialized turns, chunked
  replies, and safe Telegram API error handling,
- npm workspaces with a private `@tablemate/contracts` package containing the
  shared HTTP envelope, health, menu, restaurant, session, conversation, cart,
  order, and strict bounded presentation-block Zod schemas,
- a Fastify HTTP adapter (`src/http/`) with a health check, restaurant, menu,
  guest session, conversation, cart, and order-read routes, safe
  `{ ok, data }` / `{ ok, error }` envelopes, and in-process integration tests.
  It reuses the shared composition and never exposes Prisma, the agent, approval
  mutations, or management operations,
- signed-cookie browser guest identity with an opaque `guest_` identifier kept
  out of the response body, an HMAC-verified token, `HttpOnly`, `SameSite=Lax`,
  `Secure` in production, and create/get/reset session routes that resolve the
  session entirely server-side,
- guest conversation turns through the same runner with per-session FIFO
  serialization, a projected history that keeps user/assistant text plus valid
  assistant presentation blocks while dropping tool payloads and internal
  identifiers, and order confirmation still resolved by the existing application
  approval workflow,
- guest cart read/add/update/remove endpoints and pending/order-by-ID reads that
  delegate to the existing cart, order, and approval services with
  cookie-derived sessions and authoritative prices and totals,
- a Next.js 16 App Router customer web foundation in `apps/customer-web` that
  loads the restaurant profile and menu from the HTTP API on the server, renders
  responsive category navigation and availability-aware item cards, validates
  every response against `@tablemate/contracts`, proxies browser `/api` requests
  to a server-only `API_BASE_URL`, and provides distinct loading, empty, and safe
  error states,
- rich backend-authored chat presentation in the web app: responsive food-card
  grids, menu collections, an accessible dish detail dialog/panel, notices,
  inline cart/order summaries, and suggested-reply buttons that only fill and
  focus the composer. Add-to-cart calls the backend cart endpoint through a
  duplicate-guarded hook and shows backend-confirmed feedback; all block text is
  rendered as text, never as HTML, and malformed stored blocks fall back to
  text-only history,
- a customer web cart and order experience over the same API: a `/cart` page
  renders backend lines, quantities, line totals, and totals with absolute
  quantity updates, item removal, focus refresh, and empty/session/error states;
  the chat surfaces the authoritative pending order from
  `GET /api/v1/orders/pending`, captures the public `ord_` ID, and reads the
  resolved order back after a `yes`/`no` turn so confirmed, cancelled, and stale
  drafts are shown accurately; and a read-only `/orders/[orderId]` details page
  renders status and timestamps. The browser never calculates money, never stores
  session or order state, never exposes a confirmation identifier, and never marks
  an order confirmed from local state,

The application persists conversation sessions and messages in PostgreSQL, so
chat history survives restarts. Cart, draft, approval, and order state remain in
process memory; process restart discards it. The terminal interface uses one
conversation session per process. The Telegram interface maps each Telegram user
to an independent persisted session. Confirm orders with `yes` or `y`; cancel
with `no` or `n`. Other input leaves a pending confirmation open.

## Requirements

- Node.js `>=22.12.0` (verified with `v22.23.1`)
- npm (verified with `10.9.8`)
- PostgreSQL 16+ with the `vector` (pgvector) extension installable, and a
  database for the application plus a separate database for tests. The
  migration runs `CREATE EXTENSION IF NOT EXISTS vector`; the database user must
  be allowed to install it.

## Setup

```bash
npm install
```

`npm install` runs `prisma generate` through the `postinstall` script. If the
generated client is missing, run `npm run db:generate`.

Create a local environment file from the template:

```bash
# PowerShell
Copy-Item .env.example .env

# POSIX shell
cp .env.example .env
```

Then set `GOOGLE_GENERATIVE_AI_API_KEY` and `DATABASE_URL` in `.env`. Never
commit `.env`; it is ignored by Git. The key and `GEMINI_MODEL` are validated at
startup and used when the agent makes model requests. `DATABASE_URL` must point
at a PostgreSQL database the app may migrate. Set `TELEGRAM_BOT_TOKEN` only when
running the Telegram interface; the terminal interface does not require it. Set
`WEB_SESSION_SECRET` (at least 32 characters) and `WEB_ORIGIN` only when running
the HTTP API. `WEB_ORIGIN` is the exact browser origin of the customer web app
(for example `http://localhost:3000`); state-changing API requests from another
origin are rejected. Set `API_BASE_URL` only when the backend does not run on the
default `http://127.0.0.1:3001`; the web app proxies browser `/api` requests to it
server-side.

Create the schema:

```bash
npm run db:migrate
```

Optionally seed the two demo restaurants and their knowledge documents:

```bash
npm run db:seed
```

The seed is idempotent: running it again updates the demo rows without creating
duplicates or deleting operator-added documents.

Embed the published documents into the vector store:

```bash
npm run knowledge:ingest -- tablemate_bistro
# one document, or force a re-embedding even when unchanged:
npm run knowledge:ingest -- tablemate_bistro <documentId> --force
```

Ingestion calls the embedding provider and may incur cost. Without a document
ID it processes every `PUBLISHED` document for the restaurant. Unchanged content
and pipeline settings are skipped. A failed attempt keeps the previous chunks
active and is reported with a safe error code; rerun the command to retry.
After ingestion, the agent answers knowledge questions through the read-only
`search_restaurant_knowledge` tool for the restaurant selected by
`RESTAURANT_ID` (default `tablemate_bistro`).

For the test suite, create a dedicated database whose name ends in `_test` and
set `TEST_DATABASE_URL` in `.env`. The suite applies migrations to it
automatically and refuses to truncate any database whose name does not end in
`_test`. `npm test` fails fast when `TEST_DATABASE_URL` is missing rather than
silently skipping database tests.

## Environment variables

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `GOOGLE_GENERATIVE_AI_API_KEY` | Yes | none | Google Gemini API key. Never commit or log it. |
| `GEMINI_MODEL` | Yes | `gemini-3.5-flash-lite` in `.env.example` | Gemini model identifier. |
| `EMBEDDING_MODEL` | No | `gemini-embedding-001` | Embedding model for knowledge ingestion. The vector column is fixed at 1536 dimensions. |
| `EMBEDDING_MAX_RETRIES` | No | `2` | Bounded SDK retries per embedding batch (0–5). |
| `EMBEDDING_TIMEOUT_MS` | No | `60000` | Timeout for one embedding batch request in milliseconds. |
| `DATABASE_URL` | Yes | none | PostgreSQL connection URL used by the app and Prisma CLI. Never commit or log it. |
| `API_PORT` | No | `3001` | Local port for the HTTP API. |
| `API_BASE_URL` | Web only | `http://127.0.0.1:3001` | Server-side backend URL used by the Next.js `/api` proxy. Never exposed to the browser. |
| `WEB_SESSION_SECRET` | HTTP only | none | Secret (at least 32 characters) used to sign and verify the browser guest cookie. Never commit or log it. |
| `WEB_ORIGIN` | HTTP only | none | Exact browser origin of the customer web app, such as `http://localhost:3000`. `http`/`https` only, no credentials, path, query, or fragment. State-changing `/api/*` requests from another origin are rejected with `403`. |
| `NODE_ENV` | No | `development` | One of `development`, `test`, `production`. `production` adds the `Secure` cookie attribute. |
| `RESTAURANT_ID` | No | `tablemate_bistro` | Trusted knowledge tenant used by the agent tool and the API restaurant route. The model and client cannot choose it. |
| `TEST_DATABASE_URL` | Tests only | none | Dedicated test database; its name must end in `_test`. |
| `TELEGRAM_BOT_TOKEN` | Telegram only | none | Bot token from BotFather. Never commit or log it. |
| `LOG_LEVEL` | No | `info` | One of `debug`, `info`, `warn`, `error`. |

Missing or invalid configuration fails fast with a message that names the
variable and allowed values, but never prints the supplied values.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Run the terminal app (`src/index.ts`) directly with `tsx`. |
| `npm run dev:telegram` | Run the Telegram bot (`src/telegram/main.ts`) with `tsx`. |
| `npm run dev:api` | Build contracts, then run the HTTP API (`src/http/main.ts`) with `tsx`. |
| `npm run dev:web` | Run the customer web app (Next.js) at `http://localhost:3000`. Needs the HTTP API. |
| `npm run api` | Run the built HTTP API from `dist/http/main.js`. Requires a build first. |
| `npm run build` | Build contracts, generate Prisma Client, and compile `src/` to `dist/`. |
| `npm run build:web` | Build contracts, then create the customer web production build. |
| `npm run build:contracts` | Compile `@tablemate/contracts` to its `dist/`. |
| `npm start` | Run the built terminal app from `dist/`. Requires a build first. |
| `npm run telegram` | Run the built Telegram bot from `dist/`. Requires a build first. |
| `npm run typecheck` | Build and typecheck contracts, generate Prisma Client, type-check `src/`, `tests/`, `evaluation/`, `prisma/`, and the config files, then type-check the web app. |
| `npm test` | Build contracts, run the Vitest suite once against `TEST_DATABASE_URL`, then run the contracts and web test suites. |
| `npm run test:contracts` | Run the `packages/contracts` tests only. |
| `npm run test:web` | Build contracts, then run the customer web tests only. |
| `npm run typecheck:web` | Build contracts, then type-check the customer web app only. |
| `npm run test:watch` | Build contracts once, then run Vitest in watch mode. |
| `npm run test:db` | Build contracts, then run only the PostgreSQL integration tests. |
| `npm run check` | Typecheck, then run the test suite. |
| `npm run db:generate` | Generate Prisma Client into `src/generated/prisma`. |
| `npm run db:migrate` | Create/apply development migrations. |
| `npm run db:migrate:deploy` | Apply checked-in migrations without prompts. |
| `npm run db:seed` | Upsert the two-restaurant demo knowledge data. |
| `npm run knowledge:ingest -- <restaurantId> [documentId] [--force]` | Chunk, embed, and activate published knowledge documents for a restaurant. |
| `npm run eval:rag -- --dry-run` | Validate the evaluation dataset against the seed without provider calls. |
| `npm run eval:rag -- --allow-live` | Run live retrieval evaluation; requires a seeded/ingested database and paid provider calls. Add `--agent` and `--judge` for answer evaluation. |

## Running

Development:

```bash
npm run dev
```

Build and run the compiled output:

```bash
npm run build
npm start
```

With valid configuration, the app writes structured startup logs to stderr and
opens an interactive conversation on stdout:

```text
{"timestamp":"...","level":"info","event":"app.start","fields":{...}}
Welcome to TableMate Bistro.
You are chatting with the TableMate Restaurant Waiter.
Ask about the menu, recommendations, or your cart. Type /help for commands.
You>
```

Type natural-language requests to explore the menu and manage the cart. The CLI
shows authoritative cart totals after a cart change and presents the backend
order summary before asking for confirmation. Type `/help` to see commands,
`/exit` to end the conversation, or press Ctrl+C to leave. A model or tool error
is shown safely and does not end the conversation.

With missing configuration the app exits with code `1` and prints a safe message:

```text
Invalid environment configuration:
  - GOOGLE_GENERATIVE_AI_API_KEY is required
Copy .env.example to .env and fill in the required values.
```

If PostgreSQL is unreachable, startup fails with a safe database message and a
non-zero exit code; connection strings and credentials are never printed.

### Telegram bot

1. Create a bot with [BotFather](https://t.me/BotFather) and copy its token.
2. Put the token in `.env` as `TELEGRAM_BOT_TOKEN=...`. Never commit it.
3. Run long polling locally:

```bash
npm run dev:telegram
```

Open a private chat with the bot and send `/start`. Supported commands are
`/start`, `/help`, and `/reset`; `/reset` clears that user's conversation and
cart and starts a fresh session. Only private text conversations are supported.
Each Telegram user gets an independent session, and conversation history is
persisted in PostgreSQL. Cart and order state remain in process memory.

The adapter is webhook-compatible: `createTelegramBot` returns a grammY `Bot`,
and a future webhook host can call `bot.handleUpdate(update)` instead of
`bot.start()`. The Telegram adapter does not use a web framework. The web channel's
guest identity, session, conversation, cart, and order-read routes are implemented
over the HTTP API with origin validation, rate limiting, and a bounded chat queue,
and the customer web app renders the menu, a server-backed text chat, a cart view,
and order status from that API. Confirmation remains a `yes`/`no` chat turn. CORS
is not enabled: the browser never calls the API cross-origin. See Development
status.

### HTTP API

The API reuses the shared composition and serves authoritative backend data over
HTTP:

```bash
# The restaurant route reads the seeded profile.
npm run db:seed
npm run dev:api
```

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Liveness and service identity. |
| `GET` | `/api/v1/restaurant` | Public profile for the trusted `RESTAURANT_ID`. |
| `GET` | `/api/v1/menu` | Available menu items, ordered by category then name. |
| `GET` | `/api/v1/menu/:itemId` | One item by slug, including unavailable items. |
| `POST` | `/api/v1/sessions` | Create or resume the caller's guest session and set the guest cookie. |
| `GET` | `/api/v1/session` | Current guest session state; requires a valid cookie. |
| `POST` | `/api/v1/session/reset` | Clear the guest's conversation and cart state, then allocate a fresh session. |
| `POST` | `/api/v1/messages` | Send one customer turn through the shared runner; returns the assistant text and optional backend presentation blocks. |
| `GET` | `/api/v1/messages` | Projected conversation history for the guest's active session: assistant text plus optional valid presentation blocks. |
| `GET` | `/api/v1/cart` | Authoritative cart for the guest's active session, or an empty cart. |
| `POST` | `/api/v1/cart/items` | Add a menu item and quantity; returns the authoritative cart. |
| `PATCH` | `/api/v1/cart/items/:menuItemId` | Set one line to an absolute quantity. |
| `DELETE` | `/api/v1/cart/items/:menuItemId` | Remove one cart line. |
| `GET` | `/api/v1/orders/pending` | Current pending-confirmation order snapshot, or `null`. |
| `GET` | `/api/v1/orders/:orderId` | One owned order snapshot, scoped to the guest session. |

Responses are `{ "ok": true, "data": ... }` or
`{ "ok": false, "error": { "code", "message", "retryable" } }`. Errors are safe:
provider text, SQL, connection strings, stack traces, stock counts, and internal
profile IDs never appear. The restaurant ID and port come from configuration, so
a query string cannot select another tenant. `API_PORT` defaults to `3001` and
the listener binds `127.0.0.1`.

Every `/api/*` response carries `Cache-Control: no-store`, `Vary: Cookie`, and
`X-Content-Type-Options: nosniff` because it may depend on the guest cookie. The
customer web app sends `X-Content-Type-Options`, `X-Frame-Options`, and
`Referrer-Policy` headers and disables `X-Powered-By`; a strict
Content-Security-Policy is not configured yet.

#### Admission control

Two checks run before a request body is parsed:

- **Origin.** A `POST`, `PUT`, `PATCH`, or `DELETE` under `/api/` must come from
  `WEB_ORIGIN`. When the request carries `Origin`, it must be a serialized
  origin (scheme and host only, and `http`/`https`) that matches `WEB_ORIGIN`
  exactly after normalization; anything else is `403 REQUEST_ORIGIN_REJECTED`.
  When `Origin` is absent, a `Sec-Fetch-Site` of `same-origin` or `none` is
  accepted, `cross-site` and `same-site` are rejected, and a request with neither
  header is accepted because only a non-browser client omits both and it carries
  no ambient cookie. Reads are never origin-checked.
- **Rate limits.** In-process token buckets meter chat turns, non-chat writes,
  guest-session creation, and reads per guest (from the verified cookie) and per
  socket peer. A rejected request is `429 RATE_LIMITED` with an integer
  `Retry-After` header. Only the socket peer address is used: `X-Forwarded-For`,
  `X-Real-IP`, and `Forwarded` are ignored and `trustProxy` stays disabled, so a
  client cannot mint a new budget by changing a header.

Chat turns also pass through a bounded queue: at most 4 turns call the model at
once, at most 12 wait, and one session may hold one running plus one waiting turn.
A turn whose wait exceeds 20 seconds is shed instead of executed. A full session
queue is `429 RATE_LIMITED`; a full global queue or an expired wait is
`503 SERVER_BUSY`. Both carry `Retry-After`. Per-session FIFO ordering and the
`yes`/`no` confirmation workflow are unchanged. Limits and queue sizes are code
constants (`src/http/rate-limit-policy.ts`, `src/http/chat-queue.ts`), not
environment variables.

The API process uses `createAppServices`, so it needs the same `.env` as the
backend (Gemini key and `DATABASE_URL`) even though the read-only routes do not
call the model. It also requires `WEB_SESSION_SECRET` and `WEB_ORIGIN`; the
process fails fast with a safe message when either is missing.

#### Conversation

`POST /api/v1/messages` accepts a strict body `{ "message": "..." }` of 1–2,000
characters and requires a valid guest cookie. The server resolves the session from
the cookie, serializes concurrent turns for that session in arrival order, bounds
concurrency and queueing, and forwards the text to the same waiter runner used by
the terminal and Telegram. Different guests run independently. Client-supplied
session, guest, customer, restaurant, price, total, or confirmation fields are
rejected with `400`. Runner failures map to safe envelopes: validation is `400`,
an ended/invalid session is `401`, and model or turn-budget failures are `503`.
The response never includes a turn ID, session ID, guest ID, or tool payload. A
successful assistant reply keeps its required `text` and may include optional
strict, bounded `blocks` authored by the backend from validated tool results;
plain-text channels ignore blocks.

`GET /api/v1/messages` requires a valid cookie and returns
`{ "messages": [{ "role": "user" | "assistant", "text": "...", "blocks"?: [...] }] }`
in chronological order. It returns an empty list without creating any state when
the guest has no active session. The projection keeps only user and assistant
prose plus valid stored presentation blocks on assistant entries; tool calls,
tool results, reasoning, provider options, and internal identifiers never appear.
Blocks are rejected on user messages, and malformed stored blocks degrade to
text-only history instead of failing the read.

Order confirmation is not a separate endpoint. Send `yes` or `no` to
`/api/v1/messages`; the existing runner approval workflow handles it with the same
single-use, session-and-order-bound grant (ADR-043, ADR-045).

#### Cart and order reads

Cart routes require a valid guest cookie and resolve the session server-side.
Reads never create a customer or session: `GET /api/v1/cart` returns an empty
authoritative cart when the guest has no active session, and
`GET /api/v1/orders/pending` returns `{ "order": null }`. Cart mutations create or
resume the session, exactly like `POST /api/v1/messages`, and return
`{ "cart": ... }` with backend menu names, prices, availability, and totals.
`PATCH` sets an absolute quantity and `DELETE` removes the whole line. A malformed
body or query is rejected before any state is created.

Cart validation and business conflicts map to safe envelopes: invalid input and
quantities are `400`; unknown menu items, missing cart lines, and foreign or
unknown orders are `404`; unavailable items, insufficient stock, and cart limits
are `409`. Clients cannot supply prices, totals, discounts, session, customer,
restaurant, order, or confirmation identifiers; strict bodies and empty-query
checks reject them with `400`.

`GET /api/v1/orders/pending` returns the current backend snapshot or `null`, and
`GET /api/v1/orders/:orderId` returns any owned order status. The public order DTO
exposes the order ID, status, lines, item count, subtotal, total, currency, and
ISO timestamps (`expiresAt`, `confirmedAt`, `cancelledAt` are `null` when absent).
It omits the session ID, cart fingerprint, and every confirmation identifier.
Order creation and validation remain agent tools over the message endpoint; this
milestone adds no draft or validation routes. Cart and order state stay in process
memory.

#### Guest sessions

A browser guest is identified only by a signed `HttpOnly` cookie (`tm_guest`)
containing an opaque `guest_` identifier and its issue time. The cookie is
HMAC-signed with `WEB_SESSION_SECRET`, marked `SameSite=Lax`, `Secure` when
`NODE_ENV=production`, and expires after 30 days. It never contains a session or
customer ID. The server verifies the signature on every request and maps the
guest to one active session; request bodies on the session routes must be empty,
so a client cannot supply a session, customer, or restaurant ID. The session
state response is `{ active, startedAt, lastActivityAt }` and exposes no
identifiers. `POST /api/v1/sessions` always re-issues a fresh cookie; a missing,
malformed, tampered, or expired cookie is rejected with `401 UNAUTHORIZED`
(create mints a new guest instead). Guest-session creation has its own per-peer
budget because every call can insert a customer and a session row. Confirmation
remains a conversation turn.

## Customer web app

The customer web app is a Next.js App Router workspace app. It needs the HTTP API
running with seeded restaurant data:

```bash
npm run db:seed
npm run dev:api     # terminal 1, http://127.0.0.1:3001
npm run dev:web     # terminal 2, http://localhost:3000
```

The browser calls only same-origin `/api/*`; Next proxies those requests to
`API_BASE_URL` (default `http://127.0.0.1:3001`). The backend hostname stays
server-side, no CORS is required, and the signed guest cookie passes through the
proxy. The landing page is rendered on the server and shows the restaurant
profile, opening hours, contact links, category navigation, and the menu with
backend prices and availability. The `/chat` page is a client view over the
existing guest conversation API: it bootstraps the guest session with
`POST /api/v1/sessions`, loads the stored transcript with `GET /api/v1/messages`,
sends one text turn at a time with `POST /api/v1/messages`, and starts a new chat
through `POST /api/v1/session/reset`. History survives page refreshes because it is
stored server-side; the browser holds only the guest cookie. Assistant text and
presentation block text are always rendered as text, never as HTML; blocks add
responsive food-card grids, collections, an accessible dish detail dialog/panel,
notices, inline cart/order summaries, add-to-cart actions, and suggested replies
that only fill and focus the composer. One turn is in flight at a time, and
loading, empty, pending, and safe error states are explicit. The `/cart` page
shows backend quantities, line totals, and totals, sends absolute quantity updates
and removals, and refreshes when the tab regains focus. The chat shows the pending
order from `GET /api/v1/orders/pending`, reads the confirmed or cancelled result
back by its public order ID, and only fills `yes`/`no` into the composer; a
read-only `/orders/[orderId]` page shows status and timestamps. The browser
calculates no prices or totals, stores no browser/session state, and exposes no
confirmation identifier. Unknown pages, backend failures, an empty menu, an empty
cart, and unexpected render errors each have a distinct safe state. CORS is
intentionally not enabled; admission controls are described above. Any separate
confirmation endpoint remains deliberately absent. See ADR-046–ADR-051.

## RAG evaluation

The `evaluation/` directory is isolated from production code. It measures
retrieval and grounded-answer quality, not just API success, using a versioned
dataset of 68 questions across the two demo restaurants.

```bash
# No database, API key, or paid call:
npm run eval:rag -- --dry-run

# Live retrieval evaluation; requires DATABASE_URL, a Gemini key, and
# seeded + ingested data:
npm run eval:rag -- --allow-live

# Also run the waiter agent and an optional advisory judge:
npm run eval:rag -- --allow-live --agent --judge --limit 10
```

Deterministic checks are the source of truth:

- retrieval: Precision@K, Recall@K, MRR, hit rate, tenant violations, empty
  results, false positives for unavailable information, and latency;
- answers: expected-fact completeness, correctness, faithfulness, groundedness,
  relevance, hallucination, and appropriate uncertainty;
- scenarios: answerable, unanswerable, ambiguous, cross-restaurant, and
  multi-document;
- failures: invalid results, embedding/model errors, runner errors, and judge
  errors are isolated as safe failed cases instead of aborting the run.

The optional judge is advisory only and never changes deterministic scores.
Reports are written to the gitignored `evaluation/reports/` directory as JSON and
Markdown, with dataset size and SHA-256, configuration, metrics by restaurant,
scenario, and topic, failed cases, samples, and run-comparability notes. Live
evaluation is never part of `npm test`. The demo corpus is small, deterministic
fact matching is conservative, and conflicting/outdated knowledge is covered only
by synthetic test fixtures; treat metrics as directional.

## Project structure

```text
apps/
  customer-web/
    app/                App Router layout, landing, chat, cart, order details, loading, error, and 404
    components/         Restaurant, menu, rich chat presentation, cart, and order render components
    lib/api/            Server-only base URL, contract-validated client, landing loader
    lib/chat/           Browser conversation adapter and chat view-state hook
    lib/http/           Shared same-origin browser JSON transport
    lib/cart/           Cart browser adapter, add-to-cart hook, and cart view-state hook
    lib/orders/         Order-read adapter, order status hook, and status labels
    lib/format/         Integer money, opening-hours, and timestamp helpers
    lib/menu/           Category grouping and display labels
    lib/web-api-error.ts Shared safe API error type
    tests/              jsdom landing, menu, chat, cart, order, adapter, boundary, and proxy tests
packages/
  contracts/          Shared HTTP envelope, DTO, and presentation-block Zod schemas (compiled to dist/)
src/
  config/log-level.ts Shared log level names and type
  config/env.ts       Environment loading, Zod validation, typed AppConfig
  http/server.ts      Fastify adapter, route registration, and safe error mapping
  http/session-routes.ts Guest session create/get/reset routes
  http/message-routes.ts Conversation turn and projected history routes with optional blocks
  http/turn-serializer.ts Per-session FIFO turn queue
  http/cart-routes.ts Guest cart read/add/update/remove routes
  http/order-routes.ts Guest pending/order-by-ID read routes
  http/guest-cookie.ts HMAC-signed HttpOnly guest cookie codec
  http/envelope.ts    Shared success envelope helper
  http/errors.ts      Safe domain-to-HTTP error mapping
  http/main.ts        HTTP API entry point and graceful shutdown
  db/client.ts        Single Prisma client with the PostgreSQL driver adapter
  db/errors.ts        Safe Prisma error mapping
  repositories/customer.repository.ts Customer lookup/creation
  repositories/conversation-session.repository.ts Session and message persistence
  repositories/restaurant.repository.ts Restaurant and profile persistence
  repositories/knowledge.repository.ts Restaurant-scoped category/document persistence
  repositories/knowledge-ingestion.repository.ts Ingestion state, chunks, and pgvector writes
  repositories/knowledge-retrieval.repository.ts Restaurant-scoped active-version vector search
  repositories/pgvector.ts Validated vector-literal serialization
  data/menu.ts        Validated, frozen BDT mock menu
  domain/types.ts     Zod schemas and inferred domain types
  domain/presentation.ts Strict bounded backend presentation block schemas
  domain/order-projection.ts Public order DTO schema and projection shared with presentation
  domain/web-guest.ts Opaque browser guest identifier schema
  domain/errors.ts    Domain error taxonomy and safe messages
  domain/knowledge.ts Restaurant, profile, category, and document schemas
  domain/ingestion.ts Ingestion statuses, chunking options, and safe errors
  domain/retrieval.ts Retrieval query/options, metadata allowlist, and safe errors
  services/menu.service.ts Deterministic menu reads and filtering
  services/cart.service.ts Deterministic session-scoped cart operations
  services/customer-session.service.ts Telegram/web customer-to-active-session policy
  services/presentation.service.ts Deterministic backend presentation block builder
  services/restaurant.service.ts Restaurant profile lifecycle
  services/knowledge.service.ts Restaurant-scoped knowledge lifecycle
  services/chunking.service.ts Deterministic normalization and chunking
  services/embedding.service.ts Provider-independent embedding contract
  services/knowledge-ingestion.service.ts Ingestion lifecycle and versioning
  services/knowledge-retrieval.service.ts Restaurant-scoped semantic query and ranking
  embeddings/gemini-embedding.ts Gemini embedding adapter
  services/order.service.ts Order snapshots, validation, confirmation, cancellation
  services/order-approval.service.ts One-use application grants
  services/order-approval-workflow.ts yes/no/expiry bridging
  session/conversation-session-store.ts PostgreSQL-backed conversation histories and presentation metadata
  agent/tools/result.ts    Tool result envelope and error mapping
  agent/tools/menu.tools.ts Menu and availability tools
  agent/tools/cart.tools.ts Cart tools
  agent/tools/order.tools.ts Order preparation tools
  agent/tools/knowledge.tools.ts Read-only restaurant knowledge search tool
  agent/tools/presentation.tools.ts Strict suggested-reply choices tool
  agent/tools/index.ts     Tool-layer exports
  agent/instructions.ts    Waiter, cart, and order instructions
  agent/presentation-trace.ts Completed tool-result trace for presentation building
  agent/waiter-agent.ts    Single agent definition
  agent/runner.ts          Vercel AI SDK tool-loop runner, presentation persistence, and safe error mapping
  telegram/session-registry.ts Telegram adapter over CustomerSessionService
  telegram/message-handler.ts Commands, per-user serialization, safe errors
  telegram/bot.ts          grammY adapter, chunking, Telegram error handling
  telegram/main.ts         Telegram long-polling entry point
  cli/repl.ts              Interactive terminal conversation loop
  cli/render.ts            Backend cart panel formatting
  logging/logger.ts   JSON-lines logger with levels, context, and redaction
  composition.ts      Shared database, service, tool, and runner wiring
  knowledge-ingest.ts Management-plane ingestion operator entry point
  index.ts            Terminal composition root and startup entry point
evaluation/
  domain.ts           Dataset, metric, judge, and report schemas/types
  dataset.ts          Load, SHA-256, counts, and seed-grounding validation
  text.ts             Deterministic normalization and matching helpers
  metrics.ts          Retrieval scoring and summaries
  checks.ts           Deterministic answer checks
  answer-metrics.ts   Answer summaries
  retrieval-evaluator.ts Retrieval run over an injected search
  agent-evaluator.ts  Answer run over an injected agent
  judge.ts            Optional advisory LLM judge
  report.ts           JSON/Markdown report building and writing
  adapters.ts         Recording retrieval and in-memory sessions
  run.ts              npm run eval:rag entry point
  data/rag-eval.v1.json Versioned evaluation dataset
  reports/            Generated reports (gitignored)
prisma/
  schema.prisma       Conversation, knowledge, ingestion, and chunk models
  migrations/         Checked-in SQL, including the partial unique index and pgvector setup
  seed.ts             Seed runner (DATABASE_URL only)
  seed-data.ts        Two-restaurant demo knowledge data
tests/
  setup.ts            Loads local env and documents deterministic mock-model policy
  global-setup.ts     Applies migrations to the dedicated test database
  helpers/            In-memory repository doubles and test database guard
  unit/config/        Configuration tests
  unit/contracts/     Contract/domain drift tests
  unit/http/          HTTP adapter boundary, cookie, turn-serializer, and order-DTO tests
  unit/data/          Mock menu tests
  unit/domain/        Domain validation and error tests
  unit/logging/       Logger tests
  unit/services/      Service, ingestion, and retrieval orchestration tests
  unit/embeddings/    Gemini embedding adapter tests with mock models
  unit/session/       Conversation-session isolation tests
  unit/agent/         Agent instruction, runner, and waiter-agent tests
  unit/agent/tools/   Tool contract and envelope tests
  unit/telegram/      Telegram registry, handler, and bot adapter tests
  cli/                CLI rendering and REPL tests
  integration/agent/  Mock-model tool execution tests
  integration/cli/    Mock-model customer workflows through the REPL
  integration/db/     PostgreSQL persistence, knowledge, ingestion, retrieval, seed, concurrency, and failure tests
  integration/http/   In-process Fastify envelope, menu, restaurant, error, session, message, cart, order, and header tests
  integration/mvp/    Deterministic full-MVP scenario tests
  integration/telegram/ Mock-model Telegram continuity and isolation tests
  evaluation/         Deterministic dataset, metric, answer-check, report, and CLI tests
```

`src/generated/prisma` is generated by `prisma generate` and is gitignored. Do
not edit it by hand.

Planned and approved but not yet implemented: a strict Content-Security-Policy for
the web app. Everything else described above is implemented, including the
customer web menu, rich interactive chat with backend-authored presentation
blocks, cart, order status, guest identity, session management, conversation
turn/history with optional blocks, cart CRUD, order reads, and the HTTP admission
controls (origin validation, rate limiting, and the bounded chat queue).
See `docs/ARCHITECTURE.md` and ADR-035–ADR-051 in
`docs/TECHNICAL_DECISIONS.md`.

## Known limitations

- The API sees the Next.js proxy as its socket peer, so per-peer limits are
  effectively global ceilings for browser traffic. Real per-client IPs would
  require a trusted reverse proxy that overwrites `X-Forwarded-For` plus a
  reviewed `trustProxy` setting; neither exists yet.
- Rate-limit and queue state is in process memory and resets on restart. It is
  consistent with the single-process deployment constraint but not shared across
  processes.
- Per-guest limits are bypassable by discarding the cookie and calling
  `POST /api/v1/sessions` again; only the per-peer session-creation budget
  constrains that, so stored rows still grow slowly under sustained abuse.
- A turn that already started is never cancelled when its client disconnects; only
  queued turns are skipped. Ending an in-flight model call would change the runner
  contract.
- Cart, draft, approval, and order state lives in process memory. A session reset
  clears the cart and conversation, but order snapshots and resolved approval
  records are retained until the process exits; there is no retention sweep yet.
- A guest is identified by a 30-day signed cookie and there is no logout or
  account recovery. Stored conversation rows remain until the session is reset
  or deleted by an operator.
- Presentation blocks persisted with assistant messages are snapshots of the turn
  that authored them and can become stale after later cart, menu, or profile
  changes; live cart and order pages remain authoritative. Malformed stored blocks
  degrade to text-only history. Optional dish images are site-relative paths with
  a text placeholder fallback because no image asset or upload pipeline exists yet.
- The API is a single long-lived stateful process. It must not be deployed to a
  serverless or horizontally scaled platform without a new decision
  (ADR-008, ADR-029).

## Documentation

- [Engineering rules](AGENTS.md)
- [Product requirements](docs/PRD.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Agent design](docs/AGENT_DESIGN.md)
- [Technical decisions](docs/TECHNICAL_DECISIONS.md)
- [Implementation plan](docs/IMPLEMENTATION_PLAN.md)
- [Testing strategy](docs/TESTING_STRATEGY.md)
