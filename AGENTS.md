# AGENTS.md — TableMate Engineering Rules

> **Status: Milestones 01–13 and 17–19 complete through the interactive CLI, deterministic order approval, full MVP integration testing, the Telegram bot adapter, PostgreSQL conversation persistence, the multi-restaurant knowledge management base, the RAG document ingestion pipeline, restaurant-scoped semantic retrieval, the read-only agent knowledge tool, an isolated RAG evaluation harness, Milestone 1B (npm workspaces, shared HTTP contracts, and a Fastify HTTP API), Milestone 1C (signed-cookie guest identity and server-side session management), Milestone 1D (guest conversation turn and text-only history endpoints), Milestone 1E (guest cart CRUD and order read endpoints), Milestone 2A (the Next.js customer web menu foundation), Milestone 2B (the customer web text chat), and Milestone 2C (the customer web cart and order experience); payments remain unimplemented.**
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
> (ADR-035–ADR-048). The Next.js customer web app's restaurant and menu landing
> page, text-only waiter chat, cart view, order status panel, and read-only order
> details page are implemented in `apps/customer-web`; confirmation remains a
> `yes`/`no` chat turn, and CORS, rate limiting, and any separate confirmation
> endpoint remain approved but unimplemented. Payment processing remains
> unimplemented. Do not start later tasks without explicit approval.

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

## 3. Current repository state

Verified after the Milestone 2C customer web cart and order experience
(2026-12-15):

- `package.json` is ESM (`"type": "module"`) with npm workspaces
  (`packages/*`, `apps/*`) and scripts for `dev`, `dev:telegram`, `dev:api`,
  `dev:web`, `api`, `build`, `build:contracts`, `build:web`, `start`, `telegram`,
  `typecheck`, `typecheck:contracts`, `typecheck:web`, `test`, `test:contracts`,
  `test:web`, `test:watch`, `test:db`, `check`, `db:generate`, `db:migrate`,
  `db:migrate:deploy`, `db:seed`, `knowledge:ingest`, `eval:rag`, and
  `postinstall`.
- Installed: `ai@7.0.179`, `@ai-sdk/google@4.0.124`, `grammy@1.48.0`,
  `fastify@5.12.9`, `@prisma/client@7.10.1`, `@prisma/adapter-pg@7.10.1`,
  `pg@8.23.1`, `zod@4.6.7`, `dotenv@18.0.10`, `typescript@7.0.2`, `tsx`,
  `@types/node@^22.12.0`, `@types/pg@8.23.1`, `prisma@7.10.1`, and
  `vitest@5.1.1`. An npm override pins `effect@3.22.6` for a clean audit.
  The web workspace adds `next@16.5.1`, `react@19.3.1`, `react-dom@19.3.1`,
  `tailwindcss@4.3.5`, `@tailwindcss/postcss@4.3.5`, `postcss@8.5.35`,
  `jsdom@31.3.0`, `@testing-library/react@16.3.3`,
  `@testing-library/dom@10.4.2`, `@testing-library/jest-dom@8.0.0`,
  `@vitejs/plugin-react@6.3.1`, `@types/react@19.3.3`, and
  `@types/react-dom@19.3.0`. The private `@tablemate/contracts` workspace package
  compiles to `dist/` and is consumed by the backend and the customer web app.
- `prisma/schema.prisma` defines `Customer` with nullable unique
  `telegramUserId` and `webGuestId` identity columns, `ConversationSession`,
  `ConversationMessage`, `SessionStatus`, and `MessageRole`, plus
  `Restaurant`, `RestaurantProfile`, `KnowledgeCategory`,
  `KnowledgeDocument`, `KnowledgeDocumentStatus`,
  `KnowledgeIngestionStatus`, `KnowledgeDocumentIngestion`, and
  `KnowledgeChunk` with an `Unsupported("vector(1536)")` embedding column.
  `prisma/migrations/20261202000000_init/migration.sql` includes a hand-written
  partial unique index enforcing one `ACTIVE` session per customer.
  `prisma/migrations/20261205000000_add_restaurant_knowledge/migration.sql`
  adds the knowledge tables, indexes, and the composite category foreign key.
  `prisma/migrations/20261208000000_add_knowledge_ingestion/migration.sql`
  enables pgvector, adds ingestion and chunk tables, composite foreign keys, and
  the HNSW cosine index.
  `prisma/migrations/20261212000000_add_web_guest_identity/migration.sql` adds the
  nullable unique `webGuestId` column. `prisma7.config.ts` supplies the
  datasource URL and the `db:seed` command to the Prisma CLI.
- `src/` contains foundation modules (`config/log-level.ts`, `config/env.ts`,
  `logging/logger.ts`, `index.ts`), the shared composition factory
  (`composition.ts`), the database client and safe error mapping (`db/`),
  repositories (`repositories/`), the domain model (`domain/types.ts`), the
  web-guest identifier schema (`domain/web-guest.ts`), the
  knowledge schemas (`domain/knowledge.ts`), the error taxonomy
  (`domain/errors.ts`), the validated mock menu (`data/menu.ts`), the
  deterministic menu service (`services/menu.service.ts`), cart and order
  services, a customer-session service, an order approval service/workflow,
  restaurant and knowledge services, the ingestion pipeline
  (`domain/ingestion.ts`, `services/chunking.service.ts`,
  `services/embedding.service.ts`, `services/knowledge-ingestion.service.ts`,
  `repositories/knowledge-ingestion.repository.ts`,
  `embeddings/gemini-embedding.ts`), the retrieval contracts and graph
  (`domain/retrieval.ts`, `services/knowledge-retrieval.service.ts`,
  `repositories/knowledge-retrieval.repository.ts`,
  `repositories/pgvector.ts`), the knowledge tool
  (`agent/tools/knowledge.tools.ts`), the management-plane entry point
  (`knowledge-ingest.ts`), the tool layer, PostgreSQL-backed conversation
  history (`session/conversation-session-store.ts`), the text-only history
  projection (`services/conversation-history.service.ts`), the interactive REPL
  and cart renderer, the Telegram adapter (`telegram/session-registry.ts`,
  `telegram/message-handler.ts`, `telegram/bot.ts`, `telegram/main.ts`), and the
  Fastify HTTP adapter (`http/`).
  Payment processing is not implemented. Retrieval is constructed by shared
  composition and used by the agent through a read-only tool whose restaurant ID
  comes from trusted configuration.
- `evaluation/` is an isolated, repeatable RAG evaluation plane. Production
  `src/` code never imports it. It contains strict dataset/metric/report
  schemas (`domain.ts`), the versioned dataset (`data/rag-eval.v1.json`),
  seed-grounding validation (`dataset.ts`), deterministic text and answer checks
  (`text.ts`, `checks.ts`), retrieval and answer metrics/summaries (`metrics.ts`,
  `answer-metrics.ts`), retrieval and agent evaluators, an optional advisory
  judge (`judge.ts`), report generation (`report.ts`), evaluation-only adapters
  (`adapters.ts`), and the `npm run eval:rag` entry point (`run.ts`). Generated
  reports under `evaluation/reports/` are gitignored. Live evaluation requires
  `--allow-live`, a seeded and ingested database, and paid provider calls; it is
  never part of `npm test`.
- `prisma/seed.ts` and `prisma/seed-data.ts` define and upsert two independent
  demo restaurants, their profiles, categories, and documents. Seeding is
  idempotent and separate from prompts and production logic.
- `packages/contracts/` is the private `@tablemate/contracts` workspace with the
  HTTP envelope, health, menu, restaurant, session, message, cart, and order Zod
  schemas plus inferred types. It compiles to `dist/` and imports only Zod.
  `src/http/` is a Fastify adapter (`server.ts`, `session-routes.ts`,
  `message-routes.ts`, `turn-serializer.ts`, `cart-routes.ts`, `order-routes.ts`,
  `guest-cookie.ts`, `envelope.ts`, `errors.ts`, `main.ts`) exposing
  `GET /health`, `GET /api/v1/restaurant`, `GET /api/v1/menu`,
  `GET /api/v1/menu/:itemId`, `POST /api/v1/sessions`, `GET /api/v1/session`,
  `POST /api/v1/session/reset`, `POST /api/v1/messages`, `GET /api/v1/messages`,
  `GET /api/v1/cart`, `POST /api/v1/cart/items`,
  `PATCH /api/v1/cart/items/:menuItemId`,
  `DELETE /api/v1/cart/items/:menuItemId`, `GET /api/v1/orders/pending`, and
  `GET /api/v1/orders/:orderId`. The restaurant tenant and port come from trusted
  configuration; the guest cookie is HMAC-signed with `WEB_SESSION_SECRET`, is
  `HttpOnly` with `SameSite=Lax` (plus `Secure` in production), and carries only
  an opaque `guest_` identifier. The conversation POST resolves the session from
  the cookie, serializes turns per session, and forwards the text through the
  shared runner; the GET returns only projected `user`/`assistant` text. Cart
  reads and order reads never create a session, cart mutations use create-or-get
  through the existing customer-session policy, and order routes expose only the
  ownership-checked `getOrder` read and the approval workflow's pending read. The
  adapter imports no repositories, Prisma, CLI, Telegram, agent, or evaluation
  code. There is no confirmation, draft, validation, or cancellation endpoint;
  CORS, rate limiting, and a separate confirmation path remain unimplemented.
- `apps/customer-web/` is the `@tablemate/customer-web` Next.js 16 App Router
  workspace. It renders a mobile-first restaurant landing page from the same HTTP
  API: restaurant profile, opening hours in the restaurant time zone, contact
  links, category navigation, availability-aware menu cards, and the allergen
  disclaimer. A dedicated `/chat` page is a client view over the existing guest
  conversation API: it bootstraps the session with `POST /api/v1/sessions`, loads
  the server-backed transcript with `GET /api/v1/messages`, sends one text turn at
  a time with `POST /api/v1/messages`, and starts a new chat through
  `POST /api/v1/session/reset` after an inline confirmation. A `/cart` page reads
  `GET /api/v1/cart`, updates quantities with absolute `PATCH` bodies, removes
  lines with `DELETE`, refreshes on window focus and tab visibility, and renders
  only backend lines, line totals, and totals; a missing cookie shows a
  start-a-chat state. The chat reads `GET /api/v1/orders/pending` on bootstrap and
  after each attempted turn, captures the public `ord_` ID, and reads the resolved
  order through `GET /api/v1/orders/:orderId` so confirmed, cancelled, and stale
  drafts are reported from the backend; the panel can only fill `yes`/`no` into the
  composer and never sends or confirms by itself. A read-only
  `/orders/[orderId]` page renders the order snapshot, status, and timestamps.
  `app/page.tsx` is a thin server-side loader; `components/` holds pure render
  components plus the chat, cart, and order UI; `lib/api/` holds the server-only
  `API_BASE_URL` resolver, a contract-validated API client, and the parallel
  landing loader; `lib/chat/` holds the browser-only conversation adapter and chat
  view-state hook; `lib/http/` holds the shared browser JSON transport;
  `lib/cart/` holds the cart adapter and view-state hook; `lib/orders/` holds the
  order-read adapter, order status hook, and display status labels; `lib/format/`
  formats integer poisha, opening hours, and timestamps; `lib/menu/` groups items
  and maps display labels; and `lib/web-api-error.ts` holds the shared safe error
  type. `next.config.ts` proxies browser `/api/*` requests to `API_BASE_URL`, so no
  CORS or public API environment variable is needed. Tests use Vitest with jsdom
  and Testing Library. The app imports only `@tablemate/contracts` from the
  backend; it keeps no browser session or order storage, exposes no confirmation
  identifier, and computes no prices or totals.
- `tests/` contains foundation unit tests for configuration and logging, plus
  domain validation, error-taxonomy, mock-menu, menu-service, menu-tool,
  conversation-session, cart, order, and approval tests. CLI tests inject
  streams; AI SDK mock-model integration tests exercise tools and complete
  runner/CLI workflows without a live provider. Milestone 12 adds deterministic
  full-MVP scenario tests, independent order-workflow and cart-draft
  invalidation integration tests, session-isolation coverage, and safe
  error-handling assertions. Milestone 13 adds Telegram session-registry,
  message-handler, bot-adapter, and mock-model continuity/isolation tests. The
  PostgreSQL suite adds connection, create/retrieve, restart persistence,
  ordering, multi-customer isolation, duplicate-session, clear, invalid/expired
  session, concurrency, and connection-failure coverage. Knowledge management
  adds domain validation, restaurant/knowledge service unit tests, and
  PostgreSQL integration tests for profile lifecycle, document CRUD, listing,
  category filtering, cross-restaurant rejection, composite-FK enforcement,
  cascades, unique keys, and repeatable seeding. Ingestion adds normalization,
  chunking, embedding-contract, Gemini-adapter, and lifecycle unit tests plus
  PostgreSQL integration tests for vector dimensions, HNSW index presence,
  skip/reprocess behavior, failure preservation, duplicate positions, invalid
  dimensions, tenant isolation, concurrent runs, stale activation, cascade
  deletion, and the ingestion status. Retrieval adds strict query/option schema
  tests, service validation/error-mapping tests, query task-type adapter tests,
  and PostgreSQL integration tests for ranking, thresholds, top-K, category and
  metadata filters, published-only visibility, draft/archive exclusion, failed
  ingestion, active versions, empty knowledge bases, tenant isolation, foreign
  categories, model mismatch, and query failure. Milestone 18 adds knowledge-tool
  schema and error-mapping tests, category-key retrieval coverage, mock-model
  agent and Telegram retrieval scenarios, and the trusted-tenant assertion.
  Milestone 19 adds deterministic tests under `tests/evaluation/` for the dataset
  (size, tenants, scenarios, topics, seed grounding, drift, invariants), text
  helpers, retrieval and answer metrics, answer checks, evaluators, adapters,
  advisory-judge summaries, report rendering/writing, and CLI parsing/dry-run.
  Milestone 1B adds prototype-free contracts tests (strict schemas and boundary
  scans), a contract/domain drift test, HTTP boundary scans, and in-process
  Fastify `inject` integration tests for the health, menu, restaurant, and error
  envelopes. Milestone 1C adds guest-cookie codec tests (signature, tamper,
  duplicate, expiry, clock skew, attributes), web-guest session unit and HTTP
  integration tests (creation, resume, reset, isolation, client-supplied
  identity rejection), PostgreSQL `webGuestId` identity and concurrency tests,
  and `WEB_SESSION_SECRET`/`NODE_ENV` configuration tests. Milestone 1D adds
  message contract tests (strict body/reply/history and the input-length drift
  assertion), conversation-history projection unit tests, turn-serializer tests,
  and in-process HTTP integration tests for cookie rejection, validation,
  runner error mapping, safe thrown errors, guest isolation, per-session
  serialization, cross-guest concurrency, history ordering/filtering, and
  order confirmation through the existing runner workflow with a mock model that
  must not be called. Milestone 1E adds strict cart/order contract and drift
  tests, guest cart HTTP integration tests (cookie rejection, empty-read
  semantics, CRUD, validation, price-tampering rejection, guest isolation, reset,
  and query rejection), and order-read HTTP tests (pending and by-ID reads,
  ownership, missing state, stale drafts, and confirmation through
  `POST /messages`). Milestone 2A adds the web workspace's strict typecheck,
  integer-money and opening-hours unit tests, contract-validation and loader
  tests, jsdom component tests for the landing page, category navigation, and item
  cards, an import/environment boundary test, and a `/api` proxy configuration
  test. Milestone 2B adds the chat browser adapter tests (session bootstrap,
  contract-validated history/send/reset, safe errors, and fixed `401` recovery)
  and jsdom chat-shell tests for restored history, empty and suggestion states,
  sending, pending and duplicate-submit guards, Enter/Shift+Enter, local
  validation, safe load/send/reset failures, reset confirmation and cancellation,
  refresh continuity, malicious-text rendering, and the absence of order-specific
  controls. Milestone 2C adds browser cart/order adapter tests (contract-validated
  reads and mutations, local validation, safe `401` and backend error mapping,
  and no confirmation request), jsdom cart-view tests (loading, empty, session,
  authoritative quantities/totals, increase/decrease/remove, duplicate-submit
  guard, failed-mutation safety, focus refresh, pending banner, and malicious
  text), chat order-panel tests (backend-only pending state, yes/no fill without
  sending, confirmed and cancelled read-back, repeated confirmation, stale draft,
  failed turn, manual refresh, and new-chat reset), read-only order-details tests,
  and cart/order boundary scans for storage, confirmation identifiers, and
  confirmation endpoints. Database test files run serially because they share one
  test database.
- `tsconfig.json` is the strict typecheck configuration with `noEmit`. It
  includes `src/`, `tests/`, `evaluation/`, `prisma/`, `prisma7.config.ts`, and
  `vitest.config.ts`. `tsconfig.build.json` emits `dist/` from `src/`.
  `apps/customer-web/tsconfig.json` mirrors the strict flags for the web app and
  is checked by `npm run typecheck:web`.
- `.env.example` documents `GOOGLE_GENERATIVE_AI_API_KEY`, `GEMINI_MODEL`,
  `EMBEDDING_MODEL`, `EMBEDDING_MAX_RETRIES`, `EMBEDDING_TIMEOUT_MS`,
  `DATABASE_URL`, `API_PORT`, `API_BASE_URL` (web only), `RESTAURANT_ID`,
  `WEB_SESSION_SECRET` (HTTP only), `NODE_ENV`, `TEST_DATABASE_URL` (tests only),
  `TELEGRAM_BOT_TOKEN` (Telegram only), and `LOG_LEVEL`.
- Generated Prisma Client lives in `src/generated/prisma` and is gitignored.
  `typecheck`, `build`, and `postinstall` run `prisma generate`.
- The repository is a git repository. A local `.env` exists and is ignored;
  never read, print, or commit it.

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
    components/                Header, hero, category nav, menu, error, chat, cart, and order UI
    lib/api/                   Base URL, contract-validated client, landing loader
    lib/chat/                  Browser conversation adapter and chat view-state hook
    lib/http/                  Shared browser JSON transport for cart and order calls
    lib/cart/                  Cart browser adapter and cart view-state hook
    lib/orders/                Order-read adapter, order status hook, and status labels
    lib/format/                Integer-poisha money, opening-hours, and timestamp helpers
    lib/menu/                  Category grouping and display labels
    lib/web-api-error.ts       Shared safe API error type
    tests/                     Vitest jsdom component, chat, cart, order, client, boundary, proxy tests
packages/
  contracts/                   @tablemate/contracts HTTP DTO schemas (Zod)
    package.json
    tsconfig.json              Build configuration (emits dist/)
    tsconfig.test.json         Test typecheck configuration
    src/{envelope,health,menu,restaurant,session,messages,cart,orders,index}.ts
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
    message-routes.ts          Conversation turn and text-only history routes
    turn-serializer.ts         Per-session FIFO turn queue
    cart-routes.ts             Guest cart read/add/update/remove routes
    order-routes.ts            Guest pending and order-by-ID read routes
    guest-cookie.ts            HMAC-signed HttpOnly guest cookie codec
    envelope.ts                Shared success envelope helper
    errors.ts                  Safe domain-to-HTTP error mapping
    main.ts                    HTTP entry point and graceful shutdown
  config/
    env.ts                     Environment loading and Zod validation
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
    money.ts                   Integer minor-unit helpers and formatting
    errors.ts                  Domain error taxonomy
    knowledge.ts               Restaurant/knowledge Zod schemas and types
    ingestion.ts               Ingestion status, chunking, and embedding contracts
    retrieval.ts               Retrieval query/options, filters, and safe errors
  data/
    menu.ts                    Mock menu for the single restaurant
  services/
    menu.service.ts
    availability.service.ts
    recommendation.service.ts
    cart.service.ts
    customer-session.service.ts Customer-to-active-session policy
    conversation-history.service.ts Text-only projection of stored model history
    restaurant.service.ts      Restaurant profile lifecycle
    knowledge.service.ts       Restaurant-scoped knowledge lifecycle
    chunking.service.ts        Normalization and deterministic chunking
    embedding.service.ts       Provider-independent embedding contract
    knowledge-ingestion.service.ts Ingestion lifecycle and version activation
    knowledge-retrieval.service.ts Restaurant-scoped semantic query and ranking
    order-draft.service.ts
    confirmation.service.ts
    order.service.ts
  embeddings/
    gemini-embedding.ts        Gemini embedding adapter (only provider SDK import)
  session/
    conversation-session-store.ts PostgreSQL-backed AI SDK message history
    session-store.ts           In-memory per-session business state
    session-context.ts         App context passed to the agent run
  agent/
    waiter-agent.ts            Agent definition
    instructions.ts            System instruction text
    runner.ts                  Runner wrapper, approval loop, error handling
    tools/
      result.ts                Tool result envelope and error mapper
      menu.tools.ts
      recommendation.tools.ts
      cart.tools.ts
      order.tools.ts
      index.ts                 Tool registry/factory
  telegram/
    session-registry.ts        Thin adapter over CustomerSessionService
    message-handler.ts         Commands, per-user serialization, safe errors
    bot.ts                     grammY adapter and chunked replies
    main.ts                    Telegram long-polling entry point
  cli/
    repl.ts                    Readline loop and slash commands
    render.ts                  Authoritative cart/draft/order rendering
    approval.ts                Confirmation prompt and grant flow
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
  unit/contracts/              Contract/domain drift tests
  unit/http/                   HTTP adapter boundary scans
  integration/
  integration/db/              Isolated PostgreSQL persistence tests
  integration/http/            In-process Fastify request tests
  agent/
  security/
  cli/
  telegram/
  evaluation/                  Deterministic evaluation tests
```

The `src/http/` routes implemented so far are read-only data reads, guest session
create/get/reset, guest conversation turn/history, guest cart CRUD, and guest
pending/order-by-ID reads. Confirmation remains a `POST /api/v1/messages` turn;
there is no confirmation endpoint. The customer web app renders the restaurant
and menu landing page, a text-only waiter chat, the cart, and order status over the
same routes. CORS, rate limiting, and any separate confirmation path arrive in
later approved milestones.

Dependency direction:

```text
cli -> agent -> services -> domain
cli -> services
telegram -> agent -> services -> domain
telegram -> services, session
http -> services, domain, config, logging, @tablemate/contracts
http -> injected runner (structural interface; never src/agent)
composition -> agent, services, session, repositories, db, config
services -> domain, data, session, repositories (types), db (safe errors), Zod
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
  rules.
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
- `src/composition.ts` builds the shared graph; `src/index.ts` and
  `src/telegram/main.ts` are the only entry points that start an interface.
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
  `yes`/`no`; the history route returns only projected `user`/`assistant` text and
  never tool payloads or internal identifiers. Cart reads and order reads must not
  create a session, and cart mutations may only use the create-or-get session
  policy. Order DTOs must omit the session ID, cart fingerprint, and every
  confirmation identifier. CORS and rate limiting arrive later.
- `apps/customer-web` is implemented for menu browsing, text chat, the cart, and
  order status. It must import shared DTO types only from `packages/contracts`. It
  must not import `src/`, Prisma, the AI SDK, or the agent, and it must never
  compute prices or totals from its own data. `API_BASE_URL` is server-only and
  read only in `lib/api/base-url.ts`; the app must not use `NEXT_PUBLIC_*`
  variables. Browser data access goes through the same-origin `/api` proxy, and
  every API response is validated with the shared contracts before rendering. The
  chat adapter lives under `lib/chat/`; the shared browser transport lives under
  `lib/http/`; cart and order adapters live under `lib/cart/` and `lib/orders/`.
  They keep no browser storage or session IDs, send one chat turn at a time, and
  render all API text as text, never as HTML. The cart uses only absolute
  quantities with backend responses as the sole source of prices and totals. The
  order panel may read pending and by-ID order state and fill `yes`/`no` into the
  composer, but it must never send or confirm an order itself, expose a
  confirmation identifier, or mark an order confirmed from local state.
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
component tests, and a `packages/contracts` workspace for shared Zod DTO schemas
(ADR-035–ADR-039, ADR-046). Versions are pinned in the package manifests after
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
  persistence with a duplicate-identity race. The guest-enabled chat/cart/order
  API still needs integration tests for per-session turn serialization, foreign
  identifiers, rate limits, and origin rejection, using an injected runner and
  mock model rather than a live provider.
- The customer web app has its own Vitest + jsdom setup under
  `apps/customer-web/tests/`. It covers integer-poisha money formatting,
  opening-hours grouping and open/closed evaluation, timestamp formatting, strict
  `API_BASE_URL` validation, contract-validated API responses with safe errors, the
  parallel landing loader, the landing page, category navigation, and menu item
  cards. An import and environment boundary test proves the app never imports
  `src/`, Prisma, the AI SDK, or a non-contracts `@tablemate/*` package, never uses
  `NEXT_PUBLIC_*`, reads `process.env` only in `lib/api/base-url.ts`, and keeps
  client components away from server API modules. A configuration test proves the
  `/api` proxy rewrites to the configured backend. Tests must not require a live
  Gemini key, a real browser, a live API, or a database in `npm test`, must not
  import Prisma or `src/`, and must assert that API and agent text is rendered as
  text, never injected as HTML. The web chat has adapter and shell tests for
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
  prove cart/order code never uses browser storage, a confirmation identifier, or
  a confirmation endpoint.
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
  per guest and per client IP. Bound request body size and turn length.
- Render agent output as text in the web app; never inject it as HTML. A foreign
  order, draft, or session identifier must behave as not found.
- Keep the HTTP API a single long-lived process. Business state is in memory, so
  serverless or horizontally scaled deployment is prohibited by ADR-008/ADR-029
  without a new decision.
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

Current verified local environment:

- Node.js `v22.23.1`
- npm `10.9.8`
- `ai` `7.0.179` and `@ai-sdk/google` `4.0.124` installed
- `grammy` `1.48.0` installed
- Prisma `7.10.1` with `@prisma/client` `7.10.1`, `@prisma/adapter-pg` `7.10.1`,
  `pg` `8.23.1`, and `@types/pg` `8.23.1` installed
- Zod `4.6.7` installed
- TypeScript `7.0.2` installed
- Vitest `5.1.1` installed
- PostgreSQL 16+ with the pgvector extension installable; application and `_test`
  databases required

Implemented scripts:

```bash
npm run dev          # tsx src/index.ts (terminal)
npm run dev:telegram # tsx src/telegram/main.ts (Telegram long polling)
npm run dev:api      # build contracts, then tsx src/http/main.ts (HTTP API)
npm run dev:web      # next dev: customer web app on http://localhost:3000
npm run api          # node dist/http/main.js (built API)
npm run build        # build contracts + prisma generate + tsc -p tsconfig.build.json
npm run build:contracts # compile @tablemate/contracts to its dist/
npm run build:web    # build contracts, then next build for the customer web app
npm run start        # node dist/index.js (terminal)
npm run telegram     # node dist/telegram/main.js (Telegram)
npm run typecheck    # build/typecheck contracts + prisma generate + tsc --noEmit + web typecheck
npm test             # build contracts + vitest run + contracts tests + web tests (requires TEST_DATABASE_URL)
npm run test:contracts # run the contracts workspace tests only
npm run test:web     # build contracts, then run the customer web app tests only
npm run typecheck:web # build contracts, then type-check the customer web app only
npm run test:watch   # build contracts once, then vitest
npm run test:db      # build contracts, then vitest run tests/integration/db
npm run check        # typecheck + test
npm run db:generate  # prisma generate
npm run db:migrate   # prisma migrate dev
npm run db:migrate:deploy # prisma migrate deploy
npm run db:seed      # prisma db seed (upserts demo knowledge data)
npm run knowledge:ingest -- <restaurantId> [documentId] [--force]
                     # chunk, embed, and activate published documents
npm run eval:rag -- --dry-run  # validate the evaluation dataset; no provider calls
npm run eval:rag -- --allow-live [--agent] [--judge] [--limit n]
                     # opt-in live retrieval/agent evaluation (paid calls)
```

Environment variables (documented in `.env.example`):

```bash
GOOGLE_GENERATIVE_AI_API_KEY=... # required; never commit
GEMINI_MODEL=gemini-3.5-flash-lite # required; model identifier is configurable
EMBEDDING_MODEL=gemini-embedding-001 # optional; vector column is fixed at 1536 dimensions
EMBEDDING_MAX_RETRIES=2      # optional; 0-5, SDK retries per embedding batch
EMBEDDING_TIMEOUT_MS=60000   # optional; one batch request timeout
DATABASE_URL=postgresql://... # required; never commit or print
API_PORT=3001                # optional; HTTP API listener port, defaults to 3001
API_BASE_URL=http://127.0.0.1:3001 # web only; server-side /api proxy target; never public
NODE_ENV=development         # optional; development | test | production; production adds Secure cookies
RESTAURANT_ID=tablemate_bistro # optional; trusted knowledge tenant for agent retrieval and the API restaurant route
WEB_SESSION_SECRET=...       # HTTP API only; >=32 characters; signs the guest cookie; never commit
TEST_DATABASE_URL=postgresql://... # tests only; database name must end in _test
TELEGRAM_BOT_TOKEN=...       # optional; required only by the Telegram interface
LOG_LEVEL=info               # debug | info | warn | error
```

These scripts and variables are implemented and verified as of the Milestone 2C
customer web cart and order experience (2026-12-15). Live evaluation reuses
`DATABASE_URL`,
`GOOGLE_GENERATIVE_AI_API_KEY`, `GEMINI_MODEL`, and `EMBEDDING_MODEL`; it adds no
new variable or dependency. Do not add scripts, dependencies, or coverage tooling
without approval.

Later web-channel milestones will add `WEB_ORIGIN` (or confirmed equivalent) and
CORS/rate-limiting configuration. The web app uses a server-only `API_BASE_URL`
and a same-origin `/api` proxy (ADR-046); it does not use a public
`NEXT_PUBLIC_API_BASE_URL`. That earlier planned name is superseded. Do not add
`WEB_ORIGIN` to `.env.example`, scripts, or source until its milestone.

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
