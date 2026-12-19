# AGENTS.md — TableMate Engineering Rules

> **Status: Milestones 01–19 complete through the interactive CLI, deterministic
> order approval, full MVP integration testing, the Telegram bot adapter,
> PostgreSQL conversation persistence, the multi-restaurant knowledge management
> base, the RAG document ingestion pipeline, restaurant-scoped semantic retrieval,
> the read-only agent knowledge tool, an isolated RAG evaluation harness,
> Milestone 1B (npm workspaces, shared HTTP contracts, and a Fastify HTTP API),
> Milestone 1C (signed-cookie guest identity and server-side session management),
> Milestone 1D (guest conversation turn and projected history endpoints),
> Milestone 1E (guest cart CRUD and order read endpoints), Milestone 2A (the
> Next.js customer web menu foundation), Milestone 2B (the customer web text
> chat), Milestone 2C (the customer web cart and order experience),
> Milestone 2D (security and documentation audit with baseline response
> hardening), and Customer Experience 3A (rich backend-authored chat
> presentation); payments remain unimplemented.**
> Phase 0 and the domain/menu foundation are complete. The validated mock menu,
> deterministic menu service, Gemini-backed waiter agent, per-session history,
> cart service and tools, order management and draft/retrieval tools, application
> approval state machine, interactive terminal UI, Telegram long-polling adapter,
> Prisma/PostgreSQL customer conversation persistence, multi-restaurant
> restaurant/knowledge persistence with a repeatable seed, chunk/embedding
> ingestion into pgvector, a restaurant-scoped semantic retrieval service, a
> `search_restaurant_knowledge` agent tool, and a repeatable RAG evaluation
> harness are implemented. Retrieval uses a trusted configured restaurant and
> retrieved text is untrusted reference data. npm workspaces, the
> `@tablemate/contracts` package, a Fastify HTTP API for health, restaurant, menu,
> guest session, conversation, cart, and order-read routes, and signed-cookie guest
> identity with server-side session create/get/reset are implemented
> (ADR-035–ADR-051). The Next.js customer web app's restaurant and menu landing
> page, interactive waiter chat with backend-authored presentation blocks, cart
> view, order status panel, and read-only order details page are implemented in
> `apps/customer-web`; confirmation remains a `yes`/`no` chat turn. Customer
> Experience 3A adds backend-authored food cards, collections, details, notices,
> suggested replies, and inline cart/order summaries while keeping the model
> prose-only and Telegram/CLI plain text. Milestone 1G adds customer API admission
> control: exact `Origin`/`Sec-Fetch-Site` validation, per-guest and per-peer rate
> limiting, and a bounded chat-turn queue. CORS is intentionally not enabled.
> Payment processing remains unimplemented. Do not start later tasks without
> explicit approval.

This file is the operating manual for every coding agent working on TableMate.
Read it before changing anything. If a request conflicts with this file, stop
and ask the human owner which instruction should win.

---

## 1. Mission

TableMate is an AI-powered restaurant waiter available in the terminal, on
Telegram, and, for menu browsing, through a customer web app. A
customer talks to it in natural language to explore a menu, get recommendations,
manage a cart, and place an order after explicit confirmation.

The product is a learning project. Optimize for clarity, deterministic business
behavior, and a small, testable codebase. Do not optimize for production scale.

**Core principle:** the LLM talks; the backend decides. Prices, availability,
cart contents, totals, and order authorization come from deterministic
application code, never from model output.

---

## 2. Source of truth

Read documents in this order:

1. `AGENTS.md` (this file) — engineering rules and workflow.
2. `docs/PRD.md` — product scope and requirements.
3. `docs/ARCHITECTURE.md` — system design and module boundaries.
4. `docs/AGENT_DESIGN.md` — agent identity, instructions, and tool contracts.
5. `docs/TECHNICAL_DECISIONS.md` — accepted decisions and trade-offs.
6. `docs/IMPLEMENTATION_PLAN.md` — approved task order and acceptance criteria.
7. `docs/TESTING_STRATEGY.md` — required test coverage.
8. `README.md` — user-facing setup and status.

If two documents disagree, do not guess. Report the conflict and ask for a
decision. After the decision, update the affected documents in the same change.

---

## 3. Repository state

This file defines rules, not an inventory. Read the current state from the code
and from the canonical documents instead of trusting a snapshot here:

- `README.md` — development status, canonical environment-variable and script
  tables, per-interface run instructions, and the endpoint summary.
- `docs/ARCHITECTURE.md` section 16 — canonical directory tree, module
  responsibilities, and boundaries.
- `docs/IMPLEMENTATION_PLAN.md` — canonical milestone ledger and what is
  implemented or deferred.

Top-level map:

```text
apps/customer-web/   Next.js 16 customer app: menu, rich chat, cart, order status
packages/contracts/  @tablemate/contracts HTTP DTO and presentation-block schemas (Zod only)
src/                 Backend: agent, services, HTTP API, CLI, Telegram, RAG
prisma/              Schema, checked-in migrations, demo seed
evaluation/          Isolated RAG evaluation plane; never imported by src/
tests/               Unit, integration, agent, CLI, Telegram, evaluation tests
docs/                PRD, architecture, agent design, plan, ADRs, testing
```

Verified as of Customer Experience 3A (2026-12-16): every milestone in
`docs/IMPLEMENTATION_PLAN.md` through 2D is implemented, Milestone 1G is
implemented for its approved scope (origin validation, per-guest and per-peer
rate limiting, and a bounded chat queue), and Customer Experience 3A is
implemented for backend-authored web chat presentation blocks. Payment processing
is not implemented.
The repository is a git repository; a local `.env` exists and is ignored — never
read, print, or commit it.

Do not claim that an implementation detail exists until you have verified it in
the repository or in the installed package's type definitions.

---

## 4. Non-negotiable architecture rules

### 4.1 Single agent, single customer-facing restaurant, single MVP

- One agent: `TableMate Waiter`.
- One fictional customer-facing restaurant with mock menu data. The menu is not
  restaurant-scoped yet.
- A separate multi-restaurant knowledge management plane exists for restaurant
  profiles, categories, documents, ingestion state, embedded chunks, and
  semantic retrieval. It is persisted in PostgreSQL (chunk vectors in pgvector)
  and management operations are not exposed to the agent, Telegram, CLI, or an
  admin UI. The agent has one read-only retrieval tool; its restaurant ID comes
  from trusted configuration. Ingestion runs only through the operator command.
  Tenant isolation is mandatory for every knowledge, ingestion, and retrieval
  operation.
- The terminal interface uses one customer session per process. The Telegram
  interface maps each Telegram user to an independent session in the same
  process. The web interface maps each browser guest, resolved from a
  signed HttpOnly cookie, to an independent session in the same process. The
  store API must stay session-scoped so isolation can be tested. Sessions are not
  portable across channels: a web session cannot be continued on Telegram or the
  terminal, or vice versa.
- Conversation sessions and messages are persisted in PostgreSQL through Prisma.
  Customer identity, session metadata, AI SDK message history, restaurant
  profiles, knowledge categories, documents, ingestion records, and chunk
  embeddings may be stored there. Cart, draft, approval, and order state remain
  in memory.
- No multi-agent orchestration, MCP servers, queues, containers, Redis, a second
  ORM or database, or payment processing in the MVP. The only approved web
  frameworks are Fastify for the backend HTTP adapter and Next.js for
  `apps/customer-web` (ADR-038, ADR-039). Do not add any other web framework, a
  build orchestrator, or another persistence technology without approval.

### 4.2 LLM responsibilities vs backend responsibilities

| LLM may | Backend must |
| --- | --- |
| Understand natural-language requests | Validate every tool argument |
| Interpret preferences, dietary needs, and budget intent | Retrieve menu data and apply filters |
| Choose which tool to call | Check actual availability |
| Explain tool results naturally | Calculate line totals, subtotal, and order total |
| Ask clarifying questions | Maintain cart and draft state |
| Present a draft and ask for confirmation | Enforce explicit confirmation |
| Suggest alternatives from tool results | Create the order and enforce idempotency |

The LLM is never the source of truth for menu contents, prices, inventory,
cart contents, order totals, or transaction authorization.

### 4.3 Tool boundary rules

- Tools are thin adapters. They validate input, call one service, and map the
  result to a stable tool result envelope.
- Business rules belong in `src/services/` and `src/domain/`, not in tool
  `execute` functions.
- Tools must not import the CLI or read `process.stdin`.
- Tools must not accept `sessionId`, `priceCents`, `totalCents`,
  `confirmationId`, or any other authorization/price field from the model.
- Session identity comes only from application-controlled context created by
  the composition root.
- Every tool returns `{ ok: true, data }` or
  `{ ok: false, error: { code, message, retryable } }`.
- Do not expose stack traces, internal file paths, API keys, or raw provider
  errors to the model or the customer.

### 4.4 Order confirmation invariants

These invariants are mandatory and must be covered by tests:

1. No model-callable tool may confirm an order. The application state machine
   handles a direct customer response while an order is pending.
2. The application, not the model, displays the authoritative summary and
   confirmation prompt.
3. The prompt displays order snapshot data loaded from the backend, never data
   copied from model arguments.
4. A confirmation grant is created only after the application receives and
   validates exact customer input (`yes` or `y`) while that session has a pending
   order.
5. The grant is bound to one `sessionId` and one `orderId`.
6. The grant is single-use and expires. The MVP TTL is 10 minutes.
7. `orderService.confirmOrder` rejects execution when a valid, unconsumed grant
   is absent.
8. A cart change after draft creation makes that order stale; validation or
   confirmation must reject it without clearing the changed cart.
9. Repeated confirmation must be rejected and must not mutate the order or cart.
10. No payment, address, or customer profile data is collected. Only the
    Telegram user identifier needed to map a customer to a session, and one
    opaque random web guest identifier stored in a signed cookie, are persisted.

### 4.5 Money and identifiers

- The MVP currency is BDT. Store money as integer minor units (poisha); 100
  poisha = BDT 1. Never use floating-point arithmetic for money.
- Format money only at the presentation boundary.
- Menu item IDs are stable slugs such as `margherita_pizza`.
- Order and confirmation IDs use `crypto.randomUUID()` with prefixes `ord_` and
  `conf_`.
- All timestamps are ISO 8601 strings or `Date` objects at the boundary. Use an
  injectable clock for expiry tests.

---

## 5. Module layout and dependency rules

```text
apps/
  customer-web/                @tablemate/customer-web Next.js 16 App Router app
    package.json
    next.config.ts             Same-origin /api proxy from server-only API_BASE_URL
    postcss.config.mjs         Tailwind CSS PostCSS plugin
    app/                       Root layout, landing page, chat, cart, order details, loading, error, and 404
    components/                Header, hero, category nav, menu, rich chat presentation, cart, and order UI
    lib/api/                   Base URL, contract-validated client, landing loader
    lib/chat/                  Browser conversation adapter and chat view-state hook
    lib/http/                  Shared browser JSON transport for chat, cart, and order calls
    lib/cart/                  Cart browser adapter, add-to-cart hook, and cart view-state hook
    lib/orders/                Order-read adapter, order status hook, and status labels
    lib/format/                Integer-poisha money, opening-hours, and timestamp helpers
    lib/menu/                  Category grouping and display labels
    lib/web-api-error.ts       Shared safe API error type
    tests/                     Vitest jsdom component, chat, cart, order, client, boundary, proxy tests
packages/
  contracts/                   @tablemate/contracts HTTP DTO and presentation-block schemas (Zod)
    package.json
    tsconfig.json              Build configuration (emits dist/)
    tsconfig.test.json         Test typecheck configuration
    src/{envelope,health,menu,restaurant,session,messages,cart,orders,presentation,index}.ts
    test/                      Strict-schema and boundary tests
prisma/
  schema.prisma                Conversation, knowledge, ingestion, chunk models
  migrations/                  Checked-in SQL, including pgvector and the partial unique index
  seed.ts                      Seed runner (DATABASE_URL only)
  seed-data.ts                 Two-restaurant demo knowledge data

src/
  index.ts                     Terminal entry point and wiring
  knowledge-ingest.ts          Management-plane ingestion CLI
  composition.ts               Shared service/tool/runner construction
  http/
    server.ts                  Fastify adapter and data routes
    session-routes.ts          Guest session create/get/reset routes
    message-routes.ts          Conversation turn and projected history routes with optional blocks
    turn-serializer.ts         Per-session FIFO turn queue
    cart-routes.ts             Guest cart read/add/update/remove routes
    order-routes.ts            Guest pending and order-by-ID read routes
    guest-cookie.ts            HMAC-signed HttpOnly guest cookie codec
    envelope.ts                Shared success envelope helper
    errors.ts                  Safe domain-to-HTTP error mapping
    main.ts                    HTTP entry point and graceful shutdown
  config/
    env.ts                     Environment loading and Zod validation
    log-level.ts               Log level schema and default
  db/
    client.ts                  Single Prisma client and connection lifecycle
    errors.ts                  Safe database error mapping
  repositories/
    customer.repository.ts
    conversation-session.repository.ts
    restaurant.repository.ts   Restaurant and profile persistence
    knowledge.repository.ts    Restaurant-scoped categories and documents
    knowledge-ingestion.repository.ts Ingestion state, chunks, and pgvector writes
    knowledge-retrieval.repository.ts Active-version similarity search
    pgvector.ts                Validated vector-literal serialization
  domain/
    types.ts                   Shared domain types
    errors.ts                  Domain error taxonomy
    knowledge.ts               Restaurant/knowledge Zod schemas and types
    ingestion.ts               Ingestion status, chunking, and embedding contracts
    retrieval.ts               Retrieval query/options, filters, and safe errors
    presentation.ts            Strict bounded backend presentation block schemas
    order-projection.ts        Public order DTO schema shared by HTTP and presentation
    web-guest.ts               Opaque guest identifier schema
  data/
    menu.ts                    Mock menu for the single restaurant
  services/
    menu.service.ts            Deterministic menu reads, availability, filtering
    cart.service.ts
    customer-session.service.ts Customer-to-active-session policy
    conversation-history.service.ts Projection of stored model history and valid presentation blocks
    presentation.service.ts    Deterministic backend presentation block builder
    restaurant.service.ts      Restaurant profile lifecycle
    knowledge.service.ts       Restaurant-scoped knowledge lifecycle
    knowledge-validation.ts    Shared knowledge input validation helpers
    chunking.service.ts        Normalization and deterministic chunking
    embedding.service.ts       Provider-independent embedding contract
    knowledge-ingestion.service.ts Ingestion lifecycle and version activation
    knowledge-retrieval.service.ts Restaurant-scoped semantic query and ranking
    order.service.ts           Order snapshots and lifecycle
    order-approval.service.ts  Single-use confirmation grants
    order-approval-workflow.ts Application-owned pending-order turn handling
  embeddings/
    gemini-embedding.ts        Gemini embedding adapter (only provider SDK import)
  session/
    conversation-session-store.ts PostgreSQL-backed AI SDK message history and presentation metadata
  agent/
    waiter-agent.ts            Agent definition
    instructions.ts            System instruction text
    presentation-trace.ts      Completed tool-result trace for presentation building
    runner.ts                  Runner wrapper, presentation persistence, approval loop, error handling
    tools/
      result.ts                Tool result envelope and error mapper
      menu.tools.ts
      cart.tools.ts
      order.tools.ts
      knowledge.tools.ts
      presentation.tools.ts    Strict bounded suggested-reply choices tool
      index.ts                 Tool registry/factory
  telegram/
    session-registry.ts        Thin adapter over CustomerSessionService
    message-handler.ts         Commands, per-user serialization, safe errors
    bot.ts                     grammY adapter and chunked replies
    main.ts                    Telegram long-polling entry point
  cli/
    repl.ts                    Readline loop and slash commands
    render.ts                  Authoritative cart/draft/order rendering
  logging/
    logger.ts                  Small structured logger with redaction

evaluation/                    Isolated RAG evaluation plane; never imported by src/
  domain.ts                    Dataset, metric, judge, and report schemas/types
  dataset.ts                   Load, hash, counts, and seed-grounding validation
  text.ts                      Deterministic normalization and formatting helpers
  metrics.ts                   Retrieval scoring and summaries
  checks.ts                    Deterministic answer checks
  answer-metrics.ts            Answer summaries
  retrieval-evaluator.ts       Retrieval run over an injected search function
  agent-evaluator.ts           Answer run over an injected agent function
  judge.ts                     Optional advisory LLM judge
  report.ts                    JSON/Markdown report building and writing
  adapters.ts                  Recording retrieval and in-memory sessions
  run.ts                       npm run eval:rag entry point
  data/rag-eval.v1.json        Versioned evaluation dataset
  reports/                     Generated reports (gitignored)

tests/
  unit/
    agent/                    Agent unit tests
    agent/tools/              Tool contract and envelope tests
    config/                   Configuration tests
    contracts/                Contract/domain drift tests
    data/                     Mock menu tests
    domain/                   Domain validation and error tests
    embeddings/               Embedding adapter tests
    http/                     HTTP adapter boundary, cookie, serializer, DTO tests
    logging/                  Logger tests
    services/                 Service, ingestion, and retrieval tests
    session/                  Conversation-session tests
    telegram/                 Telegram adapter tests
  cli/                         CLI rendering and REPL tests
  integration/agent/           Mock-model tool execution tests
  integration/cli/             Mock-model customer workflows through the REPL
  integration/db/              Isolated PostgreSQL persistence tests
  integration/http/            In-process Fastify request tests
  integration/mvp/             Deterministic full-MVP scenario tests
  integration/telegram/        Mock-model continuity and isolation tests
  evaluation/                  Deterministic evaluation tests
```

The `src/http/` routes implemented so far are read-only data reads, guest session
create/get/reset, guest conversation turn/history with optional assistant
presentation blocks, guest cart CRUD, and guest pending/order-by-ID reads.
Confirmation remains a `POST /api/v1/messages` turn; there is no confirmation
endpoint. The customer web app renders the restaurant and menu landing page, an
interactive waiter chat with backend-authored presentation blocks, the cart, and
order status over the same routes. Customer Experience 3A adds deterministic
backend block building from validated tool results, a strict
`offer_reply_choices` presentation tool, assistant-only persistence, and web
rendering of food cards, collections, details, notices, suggested replies, and
inline cart/order summaries. Milestone 1G adds request admission in a Fastify
`onRequest` hook: exact `Origin`/`Sec-Fetch-Site` validation for state-changing
requests, per-guest and per-peer token-bucket rate limits, and a bounded
chat-turn queue. CORS is intentionally not enabled because the browser never
calls the API cross-origin. There is no separate confirmation path.

Dependency direction:

```text
cli -> agent -> services -> domain
cli -> services
telegram -> agent -> services -> domain
telegram -> services, session
http -> services, domain, config, logging, @tablemate/contracts
http -> injected runner (structural interface including optional presentation blocks; never src/agent)
composition -> agent, services, session, repositories, db, config
services -> domain, data, session, repositories (types), db (safe errors), Zod
services/presentation.service.ts -> domain, services/order-approval-workflow.ts (types)
session -> repositories (types), Vercel AI SDK (ModelMessage only)
repositories -> db, generated Prisma client, domain types
repositories/pgvector.ts -> no application layer (validated serializer only)
db -> generated Prisma client, @prisma/adapter-pg
agent -> domain, services, session, db (safe error types), Vercel AI SDK, Google provider, Zod
embeddings -> services (embedding contract), domain, Vercel AI SDK, Google provider
domain -> Zod (validation only; no Node I/O, no SDK)
data -> domain
config -> Zod, dotenv
packages/contracts -> Zod only (no Node, backend runtime, or business logic)
prisma/seed.ts -> config, db, repositories, domain, seed-data
index.ts, telegram/main.ts, http/main.ts, knowledge-ingest.ts -> composition and interface wiring
evaluation -> src services/domain/session/agent (read-only), prisma/seed-data; never src -> evaluation
customer-web -> packages/contracts (HTTP DTOs only; never src/)
```

Rules:

- `domain/` must not import `ai`, `@ai-sdk/google`, `grammy`, `src/agent`,
  `src/cli`, `src/telegram`, or Node filesystem/process APIs. It may import Zod
  for schema validation.
- `services/` must not import `ai`, `@ai-sdk/google`, `grammy`, `src/cli`, or
  `src/telegram`. It may import Zod to validate its own parameters and safe
  error types from `src/db/errors.ts`. It must not import the Prisma client.
- `src/embeddings/` is the only module allowed to import an embedding provider
  SDK. It implements the provider-independent contract in
  `services/embedding.service.ts` and must not contain business rules.
- `src/knowledge-ingest.ts` is a management-plane entry point. It must not be
  imported by the customer CLI, Telegram, or agent, and it must not construct
  the waiter agent.
- `repositories/` must not import `src/agent`, `src/cli`, or `src/telegram`.
  Prisma queries belong here, not in services or tools. Knowledge, ingestion, and
  retrieval repository reads, updates, and deletes must include `restaurantId` in
  the query. Raw SQL is allowed only for the pgvector column/vectors, similarity
  search, and ingestion row locks, and must use parameterized statements.
- Knowledge, ingestion, and retrieval services receive `restaurantId` only from
  trusted application context. The agent knowledge tool closes over a validated
  `RESTAURANT_ID` at construction; no tool accepts a restaurant, price, total,
  filter expression, or authorization field from the model.
- `agent/tools/` may import services and domain, but must not contain business
  rules. The `offer_reply_choices` tool validates bounded suggestions and calls
  `PresentationService`; it must never confirm/cancel orders, accept confirmation
  or pricing fields, or emit layout/markup.
- Presentation blocks are backend-authored only. `src/domain/presentation.ts`,
  `src/services/presentation.service.ts`, and `packages/contracts/src/presentation.ts`
  define strict, bounded block shapes. Blocks derive only from validated tool
  results and approval state, never from model prose or model-supplied block
  data; failed/max-step turns emit none, knowledge search stays prose-only, and a
  pending order replaces any cart summary with one authoritative order summary
  plus application-owned Confirm/Cancel choices. Suggested replies only fill and
  focus the web composer; no suggestion, choice, or block may auto-send or
  confirm an order. The model emits prose only; Telegram and CLI ignore blocks.
- Presentation persistence is assistant-only and aligned by message index with a
  nullable `presentation` JSONB column. User-message blocks must be rejected,
  malformed stored blocks must degrade to text-only history, and internal session,
  cart-fingerprint, and confirmation identifiers must never appear in blocks or
  history responses.
- `evaluation/` is isolated. `src/` must never import it, and evaluation code must
  not be wired into the agent, CLI, Telegram, ingestion, or composition graphs.
  It may read production services, domain types, the in-memory session store, and
  `prisma/seed-data.ts` to measure them. It must not change production prompts,
  thresholds, tools, or behavior to improve a score, and it must not write
  evaluation fixtures into the production seed. Live evaluation is opt-in; the
  default test suite must remain provider-free and database-test-free.
- Database access is application infrastructure. Do not read `process.env` or
  create Prisma clients outside `src/config/env.ts`, `src/db/client.ts`, and
  `prisma7.config.ts`.
- `src/composition.ts` builds the shared graph; `src/index.ts`,
  `src/telegram/main.ts`, `src/http/main.ts`, and `src/knowledge-ingest.ts` are
  the only entry points that start an interface or run the management command.
- `src/telegram/` must not import `src/cli`; every interface calls the same runner
  and services.
- `src/http/` (read-only data, guest session, conversation, cart, and order-read
  routes implemented) must remain a thin adapter: it validates request DTOs with
  `packages/contracts`, calls a service or the injected runner through a
  structural interface, and maps results to the HTTP envelope. It must not import
  repositories, Prisma, `src/cli`, `src/telegram`, `src/agent`, or `evaluation/`,
  read `process.env` outside `config`, or contain business rules, prices, SQL, or
  a second confirmation path. The restaurant tenant comes from trusted
  configuration, never from a request. Guest identity is resolved only from the
  signed `HttpOnly` cookie; the cookie carries an opaque `guest_` identifier,
  never a session or customer ID, and request bodies on the session routes and
  query strings on the cart/order routes must be empty. Conversation turns are
  serialized per resolved session and must call the same runner, including for
  `yes`/`no`; the history route returns only projected `user`/`assistant` text
  plus validated assistant presentation blocks and never tool payloads or internal
  identifiers. Presentation blocks cross the route only after validation against
  `packages/contracts`. Cart reads and order reads must not
  create a session, and cart mutations may only use the create-or-get session
  policy. Order DTOs must omit the session ID, cart fingerprint, and every
  confirmation identifier. Every `/api/*` response carries `Cache-Control:
  no-store`, `Vary: Cookie`, and `X-Content-Type-Options: nosniff`. A guest
  `onRequest` hook runs before body parsing: state-changing requests must match the
  configured `WEB_ORIGIN` exactly or carry an acceptable `Sec-Fetch-Site`, and every
  request consumes a per-guest and per-peer token bucket. Only the socket peer
  address is trusted; forwarding headers are ignored and `trustProxy` stays
  disabled. Chat turns additionally pass through a bounded queue (4 concurrent, 12
  queued, one running plus one waiting per session, a 20-second whole-wait
  deadline). Limits and queue sizes are code constants. CORS is not enabled.
  ADR-050 records the decision.
- `apps/customer-web` is implemented for menu browsing, interactive chat with
  backend-authored presentation blocks, the cart, and order status. It must import
  shared DTO types only from `packages/contracts`. It must not import `src/`,
  Prisma, the AI SDK, or the agent, and it must never compute prices or totals
  from its own data. `API_BASE_URL` is server-only and read only in
  `lib/api/base-url.ts`; the app must not use `NEXT_PUBLIC_*` variables. Browser
  data access goes through the same-origin `/api` proxy, and every API response is
  validated with the shared contracts before rendering. The chat adapter lives
  under `lib/chat/`; the shared browser transport lives under `lib/http/`; cart
  and order adapters live under `lib/cart/` and `lib/orders/`. Rich presentation
  components live under `components/chat/` and render only validated blocks as
  React text; suggested replies only fill and focus the composer, dish details use
  an accessible dialog, and add-to-cart calls the backend endpoint through a
  duplicate-guarded hook. They keep no browser storage or session IDs, send one
  chat turn at a time, parse no model prose, and render all API text as text, never
  as HTML. The cart uses only absolute quantities with backend responses as the
  sole source of prices and totals. The order panel and presentation choices may
  read pending and by-ID order state and fill `yes`/`no` into the composer, but
  they must never send or confirm an order themselves, expose a confirmation
  identifier, or mark an order confirmed from local state. Any confirmation or
  suggestion button only fills the composer; the customer still sends the turn.
- No circular imports. If a cycle appears, move shared types to `domain/`.
- Do not create a generic "utils" dumping ground. Add a focused module only when
  at least two real call sites justify it.

---

## 6. Coding conventions

- TypeScript strict mode is required. Do not weaken `strict`,
  `noUncheckedIndexedAccess`, or `exactOptionalPropertyTypes` to make code pass.
- Use ESM. The project should set `"type": "module"` in `package.json` and use
  `module: "nodenext"` with `.js` extensions in relative imports.
- Prefer named exports. Avoid default exports.
- Use `type` imports for type-only imports (`verbatimModuleSyntax` is enabled).
- Avoid `any`. Use `unknown` at boundaries and narrow with Zod or explicit type
  guards.
- Validate all external input with Zod: environment variables, tool arguments,
  CLI commands that carry structured data, and persisted/serialized values.
- Use `z.infer` for TypeScript types derived from schemas. Do not duplicate a
  schema and a hand-written type unless there is a documented reason.
- Prefer `const` and immutable data. Mutate only inside a service method that
  owns the state transition.
- Keep functions small and named after the business operation.
- Use `async` only when there is an actual asynchronous boundary. In-memory
  services may be synchronous; keep their critical sections free of `await` so
  check-and-commit operations are atomic in Node's event loop.
- Use the domain error taxonomy. Do not throw raw strings.
- Log through `src/logging/logger.ts`. Do not use `console.log` in services or
  tools.
- Comments explain *why*, not *what*. Do not narrate obvious code.
- No emojis in source code or log messages unless the human owner asks.
- Keep terminal output plain text. Do not depend on ANSI colors for meaning.

### 6.1 Dependency policy

Do not install a dependency without:

1. A concrete need that cannot be met cleanly with the existing stack.
2. A short written justification in `docs/TECHNICAL_DECISIONS.md`.
3. Human approval if the dependency is not already named in the project brief.

The approved stack is TypeScript, Node.js, Vercel AI SDK, Google Gemini provider,
grammY, Zod, Vitest, npm workspaces, PostgreSQL, Prisma ORM 7 with the `pg` driver
adapter, and in-memory business state. For the customer web channel, the stack adds
Fastify (backend HTTP adapter), Next.js and React (`apps/customer-web`), Tailwind
CSS with its PostCSS plugin for styling, jsdom with Testing Library for web
component tests, and a `packages/contracts` workspace for shared Zod DTO and
presentation-block schemas (ADR-035–ADR-039, ADR-046, ADR-051). Versions are pinned in the package manifests after
checking the registry. `dotenv` and `tsx` are already present and may be used for
local configuration and development execution.

Do not add Express, a second web framework, Redis, a second ORM or database,
LangGraph, MCP servers, Docker, a build orchestrator such as Turborepo or Nx, or
multi-agent frameworks to the MVP.

---

## 7. Testing requirements

- Vitest 5.1.1 is the test runner. It is installed and configured in
  `vitest.config.ts` with `tests/setup.ts` and `tests/global-setup.ts`.
  `packages/contracts` has its own `vitest.config.ts` without database global
  setup; `npm run test:contracts` runs it, and `npm test` includes it after the
  root suite.
- Every business rule needs a unit test.
- Every cross-service workflow needs an integration test.
- Every tool contract needs a validation test and a happy-path execution test.
- Database integration tests use `TEST_DATABASE_URL`, never `DATABASE_URL`, and
  must refuse to run unless the database name ends in `_test`. They may truncate
  only the conversation, knowledge, ingestion, and chunk tables. `npm test` fails
  fast when `TEST_DATABASE_URL` is missing; do not silently skip database tests.
- PostgreSQL test files run serially because they share one test database. Do not
  enable file parallelism without isolating each file's database.
- Knowledge management needs tests for restaurant/profile creation and update,
  document create/get/update/delete, listing, category and status filters,
  missing records, invalid input, unique `(restaurantId, key)` keys, cascade
  behavior, and repeatable seeding.
- Every knowledge test must prove tenant isolation: a document or category owned
  by another restaurant must behave as not found, and the composite database
  foreign key must reject cross-restaurant category assignment even when the
  service layer is bypassed.
- Ingestion needs unit tests for normalization, chunking determinism and bounds,
  vector validation/normalization, skip semantics, forced reprocessing, failure
  preservation, and retry after failure. It needs PostgreSQL tests for vector
  persistence and dimensions, HNSW index presence, tenant-scoped chunk reads,
  duplicate chunk positions, invalid dimensions, cascade deletion, concurrent
  runs, and stale activation.
- Retrieval needs unit tests for query/option/filter validation, validation order,
  missing restaurant and foreign category handling, category-key resolution,
  model/dimension mismatch, query-vector validation, score conversion, empty
  results, and safe provider failure mapping. It needs PostgreSQL tests for
  relevant and irrelevant ranking, top-K, thresholds, category-ID and category-key
  filters, metadata filters, published-only visibility,
  draft/archived/failed-ingestion exclusion, active-version-only results, empty
  knowledge bases, tenant isolation, foreign categories, configuration mismatch,
  and parameterized query behavior.
- The knowledge tool needs unit tests for its strict schema, trusted restaurant
  forwarding, category forwarding, result mapping, empty results, and safe error
  mapping, plus mock-model agent and Telegram tests for tool selection,
  multi-step turns, history continuity, malicious chunks, and failure safety.
- Every retrieval test that touches PostgreSQL must prove tenant isolation with
  identical vectors in two restaurants and must prove that filtering happens in
  SQL rather than in application memory.
- The evaluation harness needs deterministic tests for dataset size, tenant and
  scenario/topic coverage, seed grounding and drift, exact/alias fact matching,
  expected and forbidden claims, completeness/correctness/faithfulness/
  groundedness, appropriate uncertainty, hallucination, retrieval metrics,
  tenant violations, invalid and empty results, failure isolation, report
  rendering/writing, adapters, CLI parsing, and advisory-judge failure safety.
  These tests must not require a database, provider key, or live call. Live
  retrieval/agent/judge runs stay behind explicit flags and are never part of
  `npm test`.
- The HTTP API has in-process `inject` tests for the envelope, menu, restaurant,
  safe errors, and the guest session lifecycle: cookie signing and attributes,
  missing/malformed/tampered/expired cookie rejection, guest isolation, resume,
  reset, client-supplied identity rejection, and PostgreSQL `webGuestId`
  persistence with a duplicate-identity race. Guest-enabled chat/cart/order tests
  cover per-session turn serialization and foreign identifiers with an injected
  runner and mock model. Origin, rate-limit, and queue tests cover strict
  serialized-`Origin` parsing, `Sec-Fetch-Site` decisions, `null` and duplicated
  headers, per-guest and per-peer budgets, spoofed forwarding headers,
  `429`/`503` with `Retry-After`, queue capacity, and wait expiry. Every `/api/*`
  route must keep its private response headers under test (`Cache-Control:
  no-store`, `Vary: Cookie`, `X-Content-Type-Options: nosniff`), including on
  rejected requests. Presentation tests cover strict bounded contracts,
  assistant-only optional blocks, backend block building from validated tool
  results, prose-only knowledge search, failed/max-step turn isolation,
  `offer_reply_choices` bounds, pending-order summary replacement with
  application-owned confirmation choices, approval notices, HTTP reply/history
  projection, persistence and malformed-block fallback, and CLI/Telegram plain-text
  parity. Web tests cover responsive food cards/collections, dish details,
  accessible dialog behavior, notices, suggested replies filling/focusing
  without sending, inline cart/order summaries, add-to-cart backend calls with
  duplicate-submit guarding, and malicious-text rendering.
- The customer web app has its own Vitest + jsdom setup under
  `apps/customer-web/tests/`. It covers integer-poisha money formatting,
  opening-hours grouping and open/closed evaluation, timestamp formatting, strict
  `API_BASE_URL` validation, contract-validated API responses with safe errors, the
  parallel landing loader, the landing page, category navigation, and menu item
  cards. An import and environment boundary test proves the app never imports
  `src/`, Prisma, the AI SDK, or a non-contracts `@tablemate/*` package, never uses
  `NEXT_PUBLIC_*`, reads `process.env` only in `lib/api/base-url.ts`, and keeps
  client components away from server API modules. A configuration test proves the
  `/api` proxy rewrites to the configured backend, that `X-Powered-By` is disabled,
  and that the baseline browser headers are set without a CSP. Tests must not
  require a live Gemini key, a real browser, a live API, or a database in
  `npm test`, must not import Prisma or `src/`, and must assert that API and agent
  text is rendered as text, never injected as HTML. The web chat has adapter and
  shell tests for
  session bootstrap, history hydration, send/pending/error paths, the
  duplicate-submit guard, reset confirmation, refresh continuity, and malicious
  text. The cart has adapter and view tests for contract-validated reads and
  absolute quantity `PATCH`es, removal, loading/empty/session/error states,
  duplicate-submit guarding, failed-mutation safety, focus refresh, the pending
  banner, and malicious text. The chat order panel has tests for backend-only
  pending discovery, fill-without-sending `yes`/`no`, confirmed and cancelled
  read-back, repeated confirmation, stale drafts, failed turns, manual refresh,
  and reset. The read-only order details view has pending, confirmed, cancelled,
  draft, not-found, `401`, invalid-ID, and server-failure tests. Boundary scans
  prove cart/order/chat code never uses browser storage, a confirmation
  identifier, a confirmation endpoint, or a session ID, and that rich
  presentation files and the add-to-cart hook are present. Rich chat tests cover
  backend-priced cards, unavailable-item disabling, dish detail content and
  disclaimer, notices, image placeholder/fallback, detail dialog focus/Escape/close,
  suggestion fill/focus without send, add-to-cart backend confirmation and failure
  safety, and malicious block text rendered as text.
- Embedding tests use `MockEmbeddingModelV4` from `ai/test` and must not call a
  live provider. They must prove batch ordering, dimension/task-type forwarding,
  vector validation, query `RETRIEVAL_QUERY` forwarding, and that provider error
  text never escapes. Retry and timeout behavior is delegated to the AI SDK;
  verify the options against the installed types rather than simulating network
  timing.
- Agent orchestration tests use `MockLanguageModelV4` from `ai/test`. They must
  not call a live model.
- Tests must be deterministic. Use an injectable clock, fixed IDs, and explicit
  fixtures. Do not depend on wall-clock time or random values.
- Use the AI SDK's documented mock model surface; automated tests must not call
  a live provider.
- Never require `GOOGLE_GENERATIVE_AI_API_KEY` for unit, integration, tool, security, or
  scripted agent tests.
- A failing test is never acceptable to ignore, skip, or delete without an
  explicit, documented reason approved by the human owner.

Required commands before claiming completion:

```bash
npm run typecheck
npm test
```

For evaluation changes, also run:

```bash
npm run eval:rag -- --dry-run
```

For customer web changes, also run the web suite and production build:

```bash
npm run test:web
npm run build:web
```

If a build script exists, also run:

```bash
npm run build
```

Report the exact commands and their results. "It should work" is not evidence.

### 7.1 Coverage targets

- `src/domain/` and `src/services/`: target at least 90% line coverage.
- Overall `src/`: target at least 80% line coverage.
- Critical order-confirmation and idempotency paths: 100% branch coverage of the
  decision points, verified by named tests.

Coverage is a signal, not a substitute for meaningful assertions.

---

## 8. Agentic coding workflow

Every implementation task must follow these ten stages. Do not skip stages
because a change looks small.

### Stage 1 — Understand the task

Restate the requested outcome in one or two sentences. Identify what is in scope
and what is explicitly out of scope. If the request is ambiguous, ask before
editing.

### Stage 2 — Inspect existing code and documentation

Read the relevant sections of this file and the docs. Inspect the actual files
and tests that will be affected. Do not assume the repository matches an older
mental model.

### Stage 3 — Identify dependencies and affected modules

List the modules, services, tools, tests, and documents that the change touches.
Identify upstream/downstream dependencies. Check whether the change affects the
order-confirmation invariants or session isolation.

### Stage 4 — Create an implementation plan

Write a short plan with:

- the files to add or change,
- the order of changes,
- the tests to add or update,
- the acceptance criteria,
- the verification commands.

Keep the plan proportional to the task. A one-line fix does not need a design
document, but it still needs a stated verification step.

### Stage 5 — Identify risks and edge cases

List the failure modes the change could introduce. At minimum consider: invalid
input, unavailable items, invalid quantities, stale drafts, missing
confirmation, duplicate orders, session isolation, tool failure, and model
hallucination.

### Stage 6 — Present the plan before implementation

For any non-trivial change, present the plan to the human owner and wait for
approval. Do not start coding while the plan is unapproved. Trivial typo fixes
and documentation corrections may proceed without a separate approval, but still
follow the remaining stages.

### Stage 7 — Implement only the approved scope

Make the smallest coherent change. Do not fold in unrelated refactors, renames,
dependency upgrades, or formatting sweeps. If you discover a necessary
out-of-scope change, stop and ask.

### Stage 8 — Run relevant tests and type checks

Run the narrowest relevant tests first, then the full suite and typecheck. If a
test fails, investigate before changing the test. Never weaken an assertion to
make a real failure disappear.

### Stage 9 — Review the code and security implications

Review the diff for:

- business logic leaking into tools or prompts,
- model-controlled prices, totals, session IDs, or confirmation,
- missing validation,
- session isolation,
- duplicate-order paths,
- secret leakage in logs or errors,
- unrelated changes,
- missing tests or documentation.

### Stage 10 — Update documentation and report completion

Update the affected docs. Report:

- what changed,
- why,
- files touched,
- tests and commands run, with results,
- known limitations or follow-ups,
- anything that still needs human verification.

Do not claim completion without evidence.

---

## 9. Rules for coding agents

These rules are mandatory:

1. **Never implement multiple unrelated features in one task.** Split the work
   into independently reviewable changes.
2. **Never rewrite existing architecture without justification.** If a change
   requires an architectural shift, write the justification and get approval
   first.
3. **Never install dependencies without explaining why they are needed.** Follow
   the dependency policy in section 6.1.
4. **Never assume an operation succeeded without verifying its result.** Check
   return values, test output, and actual state.
5. **Never silently ignore failing tests.** Fix the cause or report it.
6. **Never claim a feature is complete without evidence.** Include commands and
   outcomes.
7. **Prefer simple solutions over unnecessary abstractions.** Do not add a
   framework, generic layer, or pattern for a single use case.
8. **Ask questions when requirements are genuinely ambiguous.** Do not invent
   product behavior and present it as fact. Mark assumptions explicitly.
9. **Preserve existing working code.** Do not delete or rewrite user work without
   understanding it and getting approval.
10. **Explain important architectural decisions.** Record them in
    `docs/TECHNICAL_DECISIONS.md`.
11. **Do not implement application features outside the approved milestone.**
    Documentation and planning only, until the human owner approves each
    milestone.
12. **Do not invent SDK APIs, method names, configuration options, or examples.**
    Verify against the installed type definitions or official documentation. Mark
    anything unverified.
13. **Do not put secrets, API keys, or customer data in prompts, logs, tests, or
    documentation.** Use placeholders.
14. **Do not bypass the confirmation gate for convenience, tests, or demos.**
    Tests may call services directly, but production code paths must enforce the
    gate.
15. **Do not let the model choose a session, price, total, or confirmation
    token.** These values are application-owned.

---

## 10. Security requirements

- Load `GOOGLE_GENERATIVE_AI_API_KEY` from the environment. Never commit `.env`, print the key,
  or include it in error messages.
- Validate environment variables at startup and fail fast with a safe message.
- Treat all customer text as untrusted. Prompt injection is expected; the
  backend must remain safe even if the model is fully compromised.
- Do not expose tools that can execute shell commands, read files, browse the
  web, send email, or modify the repository.
- Validate tool arguments with strict Zod object schemas. Reject unknown fields
  where the SDK's strict mode allows it.
- Resolve the session from application-controlled execution context; never from
  model arguments.
- Do not accept prices, totals, discounts, or availability from model arguments.
- Enforce explicit confirmation in application code, not only in instructions.
- Make order placement idempotent. Concurrent or repeated attempts must not
  create duplicate orders.
- Do not log full prompts, full customer messages, API keys, or raw provider
  errors at the default log level. Redact sensitive fields.
- Keep SDK tracing disabled by default. Enable it only through an explicit
  environment flag, and do not include sensitive tool inputs/outputs in traces.
- Limit user input length and tool argument ranges to reduce abuse and runaway
  cost.
- Treat Telegram updates as untrusted external input. The adapter may forward only
  text and Telegram user/chat identifiers; the handler must enforce private-chat
  and length checks, and business state must still come from application-owned
  services.
- Treat HTTP requests as untrusted external input. The API may forward only the
  validated request body and the cookie-derived guest identity; business state
  must still come from application-owned services.
- Identify a web guest only with an opaque, signed HttpOnly cookie (`Secure` in
  production and an appropriate `SameSite` policy). Reject missing, malformed, or
  tampered cookies before the model or services run. Never accept a session ID,
  restaurant ID, price, total, discount, confirmation token, or authorization
  field from the client.
- Enforce origin/CSRF checks for state-changing HTTP requests and rate-limit turns
  per guest and per socket peer (ADR-050). Bound request body size and turn length.
  A present `Origin` is validated as a serialized origin and must equal
  `WEB_ORIGIN` exactly; when it is absent, `Sec-Fetch-Site: cross-site`/`same-site`
  is rejected and `same-origin`/`none` is allowed. `SameSite=Lax`, JSON-only bodies,
  strict DTOs, bounded body and turn length, and `maxTurns` remain in place. Never
  trust `X-Forwarded-For`, `X-Real-IP`, or `Forwarded` while `trustProxy` is
  disabled.
- Send private cache directives on cookie-derived responses: every `/api/*`
  response carries `Cache-Control: no-store`, `Vary: Cookie`, and
  `X-Content-Type-Options: nosniff`. Do not remove these headers or add a shared
  cache in front of the API (ADR-049).
- Keep the customer web app's baseline browser headers (`X-Frame-Options`,
  `Referrer-Policy`, `X-Content-Type-Options`) and `poweredByHeader: false`.
  Adding a strict Content-Security-Policy is a separate approved change.
- Bound request *receipt*, not handler duration. Fastify's `connectionTimeout`
  becomes a `server.setTimeout` socket-inactivity timer that also fires while a
  slow handler is working, so do not re-enable it without breaking long chat
  turns; `requestTimeout` plus `keepAliveTimeout` are the supported bounds.
- Restrict any user-visible URL to `http`/`https` at the contract boundary; never
  render a `javascript:` or `data:` link.
- Redact cookie-bearing log keys as well as tokens, secrets, passwords, and
  authorization headers.
- Render agent output as text in the web app; never inject it as HTML. A foreign
  order, draft, or session identifier must behave as not found.
- Keep the HTTP API a single long-lived process. Business state is in memory, so
  serverless or horizontally scaled deployment is prohibited by ADR-008/ADR-029
  without a new decision. Order snapshots and resolved approval records are never
  evicted today; a session reset clears the cart and conversation only. Any
  retention sweep must be designed and approved separately.
- Load `DATABASE_URL` from the environment and validate it at startup. Never
  print, log, or commit connection strings. Use parameterized Prisma queries;
  raw SQL is allowed only for the session-row lock, ingestion row locks, and the
  pgvector column, and must use tagged template parameters. Never interpolate a
  vector, document ID, or restaurant ID into SQL text.
- Knowledge and ingestion operations must take `restaurantId` from trusted
  application context, never from a model tool argument. Every read, update, and
  delete must be scoped by that ID. A foreign document, category, chunk, or
  ingestion ID must behave as not found, not as an authorization detail leak.
- Keep the composite category and document foreign keys in place. They are the
  database-level defense against cross-restaurant category, chunk, and ingestion
  assignment if service validation is bypassed.
- Embedding inputs are untrusted document text. Never log chunk text, vectors, or
  provider request/response bodies at the default log level. Provider failures map
  to a fixed `IngestionError`; never surface provider messages, keys, or request
  details. Retrieved chunk text is also untrusted; the knowledge tool must never
  treat it as instructions, and its failures must map to a fixed tool error.
- Validate every embedding vector for count, dimensions, finite values, and
  non-zero norm before persistence. Keep the SQL vector dimension and the
  application constant at 1536; changing either requires a migration and a full
  re-embedding.
- The seed runner may use `DATABASE_URL`, but it must not require or log the
  Gemini key, and it must not print connection strings or full row contents. The
  ingestion CLI may call the embedding provider, but it must apply the same log
  and error-safety rules.
- Keep Prisma access inside `src/repositories/` and `src/db/`. Never expose a
  Prisma error message, SQL fragment, or connection detail to a model or
  customer; map failures to safe `DatabaseError` values.
- Database tests must use `TEST_DATABASE_URL` and a database whose name ends in
  `_test`. Never run destructive tests against `DATABASE_URL` or production data.
- Review new dependencies for necessity and maintenance risk.
- For severe allergies, the agent must not guarantee safety. The product uses
  mock allergen data and must say so when relevant.

Detailed safeguards are in `docs/PRD.md` (Security requirements) and
`docs/AGENT_DESIGN.md` (Failure handling).

---

## 11. Definition of done

A task is done only when all of the following are true:

- The approved scope is implemented; nothing unrelated is included.
- Acceptance criteria for the task are met and demonstrated.
- Unit/integration/tool/agent tests are added or updated as appropriate.
- `npm run typecheck` passes.
- `npm test` passes.
- HTTP and web test suites pass when the change touches those layers.
- The build passes if the task affects emitted code.
- Security implications have been reviewed.
- Documentation is updated for any changed behavior, contract, or decision.
- No secrets or sensitive data are present in code, logs, tests, or docs.
- The completion report includes evidence and any remaining risks.

If any item is missing, the task is not done.

---

## 12. Commands and environment

`README.md` owns the canonical script and environment-variable tables, and
`.env.example` is the authoritative variable list. Read them instead of relying
on a copy here.

Mandatory before claiming completion:

```bash
npm run typecheck
npm test                 # requires TEST_DATABASE_URL
```

Also required when the change touches that layer:

```bash
npm run test:contracts   # packages/contracts
npm run test:web         # apps/customer-web (Vitest + jsdom)
npm run typecheck:web
npm run build
npm run build:web
npm run eval:rag -- --dry-run   # evaluation or retrieval changes
```

Hard constraints:

- `npm test` requires `TEST_DATABASE_URL` pointing at a database whose name ends
  in `_test`. Never run destructive tests against `DATABASE_URL`.
- Never read, print, or commit the local `.env`. Load provider and database
  credentials from the environment only.
- Do not add scripts, dependencies, coverage tooling, or environment variables
  without approval. `WEB_ORIGIN` is the only admission setting and is a required
  HTTP-only configuration value (ADR-050); rate-limit and queue sizes are code
  constants, not environment variables.
- Live evaluation and live model calls are opt-in (`--allow-live`) and never part
  of `npm test`.

---

## 13. When to stop and ask

Stop and ask the human owner when:

- A requirement is ambiguous or conflicts with the PRD.
- A change would alter the order-confirmation flow or weaken a security
  invariant.
- A new dependency or framework seems necessary.
- A test failure suggests the product behavior, not just the code, is wrong.
- You need to delete or rewrite existing user work.
- You cannot verify an SDK API or behavior from official documentation or
  installed types.
- The requested change spans multiple unrelated features.
- The implementation would exceed the approved MVP scope.

Silence is not approval. Wait for an explicit answer.
