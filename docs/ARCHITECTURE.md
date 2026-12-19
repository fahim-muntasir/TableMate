# TableMate — System Architecture

**Status:** Milestones 01–19 implemented: PostgreSQL conversation persistence,
the multi-restaurant knowledge management base, the RAG document ingestion
pipeline, restaurant-scoped semantic retrieval, the read-only agent knowledge
tool, and an isolated RAG evaluation harness, plus the Gemini-backed waiter agent,
menu/cart tools, session history, order management, application-owned approval,
interactive terminal REPL, Telegram adapter, and deterministic full MVP
integration coverage. Customer conversation sessions and messages, restaurant
profiles, knowledge categories, documents, ingestion state, chunks, and chunk
vectors are stored in PostgreSQL; chunk vectors use pgvector through parameterized
SQL. Retrieval is exposed to the agent through `search_restaurant_knowledge` with
a trusted configured restaurant ID. Cart, draft, approval, and order state remain
in memory. npm workspaces, the `@tablemate/contracts` package, a Fastify HTTP API,
signed-cookie guest identity with server-side session create/get/reset, guest
conversation turn/history, guest cart CRUD, and guest order reads are implemented
(ADR-035–ADR-051). Milestone 2D adds baseline transport hardening — private
response headers, a bounded request-receive timeout, restricted restaurant link
protocols, and cookie-aware log redaction. Milestone 1G adds request admission:
exact `Origin`/`Sec-Fetch-Site` validation for state-changing requests, per-guest
and per-peer token-bucket rate limiting, and a bounded chat-turn queue. Customer
Experience 3A adds backend-authored presentation blocks to the web chat: menu
cards, collections, dish details, notices, suggested replies, and inline cart and
order summaries. The model remains prose-only, blocks are persisted alongside
assistant messages, and plain-text channels ignore them. The Next.js customer web
app's restaurant and menu landing page, interactive waiter chat, cart view,
pending-order panel, and read-only order details view are implemented in
`apps/customer-web`; confirmation remains a `yes`/`no` chat turn. Payment
processing remains future work.
**Version:** 3.15
**Date:** 2026-12-16
**Related documents:** `AGENTS.md`, `docs/PRD.md`, `docs/AGENT_DESIGN.md`,
`docs/TECHNICAL_DECISIONS.md`, `docs/IMPLEMENTATION_PLAN.md`,
`docs/TESTING_STRATEGY.md`

**Implementation status:** the implemented surface is summarised in
`README.md` (Development status) and tracked per milestone in
`docs/IMPLEMENTATION_PLAN.md`. Module responsibilities are listed in section 4
and the canonical directory tree is in section 16.

---

## 1. Architectural overview

TableMate is a layered multi-interface application (terminal, Telegram, and a
customer web app over HTTP) with a single LLM agent and a deterministic
service core.

The architecture exists to enforce one rule:

> The LLM may understand, decide, and explain. The backend must validate,
> retrieve, calculate, authorize, and persist.

The design therefore separates:

- **Conversation orchestration** — Vercel AI SDK `ToolLoopAgent`, Gemini, and
  registered menu tools.
- **Business services** — menu (including availability and recommendation
  filtering), cart, order lifecycle, and application-owned approval.
- **Domain model** — types, money rules, state transitions, and errors.
- **Interfaces** — terminal REPL, Telegram adapter, a Fastify HTTP adapter over
  the shared services, and a Next.js customer web app with menu browsing, rich
  chat, cart, and order views for the web channel.
- **Infrastructure** — mock menu data, PostgreSQL conversation persistence
  through Prisma, interface I/O, and logging.
- **Composition root** — a single entry point that wires everything together.

No service imports the agent SDK. No tool contains business rules. No model
output is trusted for prices, inventory, totals, or authorization.

### 1.1 Design principles

1. **Deterministic core, probabilistic edge.** The LLM is at the edge; the
   services are deterministic.
2. **Tools are adapters, not brains.** A tool validates input, calls one service,
   and returns a stable result envelope.
3. **Session identity is application-owned.** The model never supplies a session
   ID.
4. **Confirmation is application-owned.** Only an explicit direct customer
   response received while that session has a pending order can authorize it.
5. **Snapshots beat live recalculation for confirmation.** A draft freezes what
   the customer is confirming.
6. **Fail safely and visibly.** Errors are typed, logged, and explained without
   leaking internals.
7. **Small and testable.** No framework or abstraction without a demonstrated
   need.

---

## 2. System context

```mermaid
flowchart LR
    Customer[Customer] -->|natural language| CLI[Terminal CLI]
    Customer -->|natural language| Web[Customer Web App]
    Web -->|HTTP / JSON| HttpApi[HTTP API Adapter]
    HttpApi -->|user turn| Runner[Agent Runner]
    CLI -->|user turn| Runner
    Runner <-->|session-scoped ModelMessage[]| ConversationStore[(Conversation Session Store)]
    ConversationStore <-->|Prisma| Database[(PostgreSQL)]
    Runner -->|prompt + tools| SDK[Vercel AI SDK]
    SDK <-->|Gemini API| Model[Google Gemini]
    SDK -->|tool call| Tools[Typed Function Tools]
    Tools -->|validated request| Services[Business Services]
    Services --> Domain[Domain Model]
    Services --> MenuData[(Mock Menu Data)]
    Services --> BusinessState[(In-Process Cart/Order/Approval State)]
    CLI -->|direct customer response| Runner
    HttpApi -->|direct customer response| Runner
    Runner -->|yes / no decision| Approval[Order Approval Workflow]
    Approval -->|grant / cancel| OrderSvc[Order Service]
    CLI -->|cart changes| Renderer[Deterministic Cart Renderer]
    Renderer --> CartSvc[Cart Service]
```

> The web app renders the restaurant and menu landing page, rich waiter chat with
> backend-authored presentation blocks, cart, and order status. The HTTP node
> serves read-only data routes, guest session create/get/reset, conversation
> turn/history (including optional validated blocks), cart CRUD, and order reads.

### 2.1 External dependencies

- Google Gemini through the `@ai-sdk/google` provider and Vercel AI SDK.
- grammY (`grammy@1.48.0`) for Telegram Bot API long polling. The bot is a
  second interface over the same runner and services.
- Node.js terminal (`node:readline`) with injectable streams and an abort signal
  for graceful Ctrl+C handling.
- PostgreSQL through Prisma ORM 7 (`prisma@7.10.1`, `@prisma/client@7.10.1`,
  `@prisma/adapter-pg@7.10.1`, and `pg@8.23.1`) with the pgvector extension for
  chunk embeddings. Customer conversation sessions and messages, restaurant
  profiles, knowledge categories, documents, ingestion state, and chunks are
  persisted. Menu, cart, draft, approval, and order state remain in memory.
- No cache, queue, or external restaurant system. The web channel adds Fastify
  (`fastify@5.12.9`) for the HTTP API, Next.js 16 (`next@16.5.1`) with React 19
  (`react@19.3.1`) in `apps/customer-web`, and Tailwind CSS 4
  (`tailwindcss@4.3.5`, `@tailwindcss/postcss@4.3.5`) for styling
  (ADR-035, ADR-038, ADR-046).

---

## 3. Container and module view

```mermaid
flowchart TB
    subgraph Entry
        Index[src/index.ts<br/>terminal entry]
        TelegramMain[src/telegram/main.ts<br/>Telegram entry]
        Composition[src/composition.ts<br/>shared wiring]
        Config[src/config/env.ts]
    end

    subgraph Interface
        REPL[src/cli/repl.ts]
        Render[src/cli/render.ts]
        TelegramBot[src/telegram/bot.ts]
        TelegramHandler[src/telegram/message-handler.ts]
        TelegramRegistry[src/telegram/session-registry.ts]
        HttpApi[src/http/<br/>Fastify HTTP API]
        WebApp[apps/customer-web<br/>Next.js menu, chat, cart, and order views]
        Logger[src/logging/logger.ts]
    end

    subgraph AgentLayer
        AgentDef[src/agent/waiter-agent.ts]
        Instructions[src/agent/instructions.ts]
        AgentRunner[src/agent/runner.ts]
        ToolRegistry[src/agent/tools/index.ts]
        ToolResult[src/agent/tools/result.ts]
    end

    subgraph Services
        MenuSvc[menu.service]
        CartSvc[cart.service]
        CustomerSessionSvc[customer-session.service]
        OrderSvc[order.service]
        ApprovalSvc[order-approval.service]
        ApprovalWorkflow[order-approval-workflow]
    end

    subgraph Core
        Domain[src/domain]
        ConversationStore[src/session/conversation-session-store.ts]
        Repositories[src/repositories]
        DbClient[src/db/client.ts]
        Prisma[(PostgreSQL via Prisma)]
        MenuData[src/data/menu.ts]
    end

    Index --> Config
    Index --> Composition
    Index --> REPL
    TelegramMain --> Config
    TelegramMain --> Composition
    TelegramMain --> TelegramBot
    TelegramBot --> TelegramHandler
    TelegramHandler --> TelegramRegistry
    TelegramHandler --> AgentRunner
    TelegramRegistry --> ConversationStore
    TelegramRegistry --> CustomerSessionSvc
    WebApp -->|HTTP / JSON| HttpApi
    HttpApi --> AgentRunner
    HttpApi --> CustomerSessionSvc
    HttpApi --> ConversationStore
    Composition --> AgentRunner
    Composition --> CartSvc
    Composition --> ConversationStore
    Composition --> CustomerSessionSvc
    Composition --> DbClient
    CustomerSessionSvc --> Repositories
    ConversationStore --> Repositories
    Repositories --> DbClient
    DbClient --> Prisma
    Index --> Logger
    REPL --> Render
    AgentRunner --> AgentDef
    AgentRunner --> ConversationStore
    AgentRunner --> ApprovalWorkflow
    AgentDef --> Instructions
    AgentDef --> ToolRegistry
    ToolRegistry --> ToolResult
    ToolRegistry --> MenuSvc
    ToolRegistry --> CartSvc
    ToolRegistry --> OrderSvc
    Render --> CartSvc
    MenuSvc --> MenuData
    CartSvc --> MenuSvc
    ApprovalWorkflow --> ApprovalSvc
    ApprovalWorkflow --> OrderSvc
    OrderSvc --> MenuSvc
    OrderSvc --> ApprovalSvc
    Services --> Domain
```

> The diagram is a responsibility map, not a strict import graph. The import
> rules in section 4 are authoritative.

---

## 4. Module responsibilities and boundaries

| Module | Responsibility | Must not do |
| --- | --- | --- |
| `src/index.ts` | Load config, construct the shared application, wire the terminal REPL, start the terminal interface | Contain business rules or prompt logic |
| `src/composition.ts` | Construct services, tools, the conversation store, and the Gemini-backed runner once for all interfaces | Start an interface or read terminal/Telegram input |
| `src/http/` (health, menu, restaurant, guest session, conversation, cart, and order-read routes implemented) | Validate request DTOs with `packages/contracts`, verify the signed guest cookie, call the existing services/runner, and map results to the `{ ok, data }` / `{ ok, error }` envelope | Import repositories, Prisma, CLI, Telegram, agent, or evaluation code; contain business rules, prices, SQL, or a second confirmation path |
| `apps/customer-web/` (menu, interactive chat, cart, and order views implemented) | Next.js customer app for browsing the restaurant profile and menu, chatting with the waiter with backend-authored presentation blocks, adding dishes to the cart, and reading authoritative cart and order status over the shared HTTP API | Import `src/`, Prisma, the AI SDK, or the agent; compute prices or totals from its own data; inject API, agent, or presentation text as HTML; auto-send suggestions or confirm orders |
| `packages/contracts/` (implemented) | Shared Zod envelope/DTO and presentation-block schemas and inferred types for the HTTP contract | Contain business logic, import the backend runtime, or import Node APIs |
| `src/config/env.ts` | Load `.env`, validate variables with Zod (including `DATABASE_URL`), return typed config | Log secrets or read business state |
| `src/db/client.ts` | Create one Prisma client with the PostgreSQL driver adapter, verify connectivity, and disconnect on shutdown | Contain business rules or accept a model-supplied URL |
| `src/db/errors.ts` | Map Prisma failures to safe `DatabaseError`/`UniqueConstraintError` values | Leak SQL, connection strings, or credentials |
| `src/repositories/customer.repository.ts` | Find or create a customer by Telegram user ID or web guest ID | Contain session or conversation rules |
| `src/repositories/conversation-session.repository.ts` | Persist sessions and ordered messages with transactions and row locking | Contain agent or interface logic |
| `src/repositories/restaurant.repository.ts` | Persist restaurants and their one-to-one profiles; create/upsert in a transaction | Contain category or document rules |
| `src/repositories/knowledge.repository.ts` | Persist per-restaurant categories and documents with restaurant-scoped reads, writes, and deletes | Contain agent, interface, or validation policy |
| `src/repositories/knowledge-ingestion.repository.ts` | Persist ingestion state, chunk rows, and pgvector data with restaurant-scoped queries; vector writes use parameterized raw SQL | Contain chunking, embedding, or agent policy |
| `src/repositories/knowledge-retrieval.repository.ts` | Run restaurant-scoped active-version similarity search, optional category/metadata filters, and read active embedding configurations with parameterized SQL | Contain query text, ranking policy, or agent logic |
| `src/repositories/pgvector.ts` | Serialize a validated numeric vector into the pgvector text literal used as a bound parameter | Accept unvalidated values or interpolate into SQL |
| `src/domain/types.ts` | Zod schemas and inferred types for menu, preferences, cart, orders, and enums; also owns total arithmetic | Import SDK, CLI, or Node I/O |
| `src/domain/knowledge.ts` | Zod schemas and inferred types for restaurant profiles, opening hours, categories, documents, metadata, and list filters | Import SDK, database, or interface layers |
| `src/domain/ingestion.ts` | Ingestion statuses/results, chunking options, embedding constants, and safe ingestion errors | Import SDK, database, or interface layers |
| `src/domain/retrieval.ts` | Retrieval query/option schemas, defaults, metadata-filter allowlist, result shape, and safe retrieval errors | Import SDK, database, or interface layers |
| `src/domain/presentation.ts` | Strict, bounded backend presentation block schemas and inferred types | Import SDK, database, or interface layers |
| `src/domain/order-projection.ts` | Public order DTO schema and projection shared by HTTP order routes and presentation blocks | Expose session ownership, cart fingerprints, or confirmation identifiers |
| `src/domain/errors.ts` | Error taxonomy and domain error class/factory | Depend on SDK or HTTP concepts |
| `src/data/menu.ts` | Validated, frozen mock menu for the single restaurant | Mutate at runtime |
| `src/services/menu.service.ts` | List, filter, retrieve, and validate availability for menu items; deterministic filtering covers recommendation constraints | Call the model or format chat prose |
| `src/services/cart.service.ts` | Keep session-keyed cart lines in memory; add, update, remove, view, and clear carts; resolve menu data and enforce cart limits | Accept prices, calculate order authorization, or depend on the agent/CLI |
| `src/services/order.service.ts` | Create immutable snapshots, validate availability, and manage order lifecycle | Prompt the customer or accept model-controlled prices |
| `src/services/order-approval.service.ts` | Store pending session/order approval, validate direct customer responses, and issue/consume one-use grants | Read terminal input or accept model-generated approval |
| `src/services/order-approval-workflow.ts` | Coordinate explicit approval response with confirmation, cancellation, or expiry; cancellation is idempotent | Call the model or read terminal input |
| `src/services/customer-session.service.ts` | Map a customer identity to one active session; reset by clearing the old cart/session and creating a fresh one; enforce one active session per customer | Touch Telegram APIs or agent state |
| `src/services/presentation.service.ts` | Deterministically build bounded presentation blocks from validated tool results, approval states, and public cart/order DTOs | Read model prose, accept model-supplied prices or block shapes, or expose confirmation identifiers |
| `src/services/restaurant.service.ts` | Validate restaurant/profile input and enforce restaurant and profile existence | Expose data through agent tools yet |
| `src/services/knowledge.service.ts` | Validate category/document input, enforce restaurant ownership, and orchestrate document lifecycle | Accept `restaurantId` from model input or bypass repository scoping |
| `src/services/chunking.service.ts` | Normalize knowledge text and split it into deterministic, paragraph-aware chunks with bounded overlap | Call a provider or touch the database |
| `src/services/embedding.service.ts` | Provider-independent document and query embedding contracts plus vector validation/L2 normalization | Import an embedding provider SDK |
| `src/services/knowledge-ingestion.service.ts` | Orchestrate validation, skip/reprocess decisions, embedding, versioned activation, and failure handling | Accept provider data or restaurant IDs from model input |
| `src/services/knowledge-retrieval.service.ts` | Validate retrieval input, enforce restaurant/category/config ownership, embed the query, run active-version search, and map scores/results | Accept a restaurant, price, filter expression, or authorization field from model input |
| `src/embeddings/gemini-embedding.ts` | Gemini adapter over `embedMany` with batching, timeout, bounded retries, and safe errors | Contain business rules or log text/vectors |
| `src/knowledge-ingest.ts` | Operator CLI that ingests one or all published documents for a restaurant | Start the customer app or accept a model-supplied restaurant ID |
| `prisma/seed-data.ts`, `prisma/seed.ts` | Define and upsert two demo restaurants, their categories, and documents | Run in request paths or contain prompt text |
| `src/session/conversation-session-store.ts` | Create, retrieve, append, update, and clear SDK message history and optional aligned presentation metadata through the repository boundary | Depend on Gemini, terminal I/O, or business state |
| `src/agent/instructions.ts` | Build the system instruction text | Contain dynamic business facts |
| `src/agent/presentation-trace.ts` | Flatten completed tool results from agent steps for the deterministic presentation builder | Include model reasoning, content, or provider metadata |
| `src/agent/waiter-agent.ts` | Construct the single `Agent` with tools and model config | Contain business rules |
| `src/agent/runner.ts` | Run AI SDK turns, build and persist backend presentation blocks, render backend order summaries, and route direct yes/no input to the approval workflow while pending | Decide order validity or choose a session ID |
| `src/agent/tools/*` | Validate tool input, call one service, map result to the envelope | Calculate totals or mutate state directly |
| `src/agent/tools/knowledge.tools.ts` | Expose one tenant-scoped semantic search; forward a bounded query and optional category key; map chunks to a source-bearing envelope | Accept a restaurant ID, filters, limits, thresholds, or authorization fields from the model |
| `src/agent/tools/presentation.tools.ts` | Expose `offer_reply_choices`, validating one to four short suggested replies that only fill the web composer | Confirm/cancel orders, emit layout or prices, or accept arbitrary markup |
| `src/cli/repl.ts` | Read input, handle `/help`, `/exit`, EOF, and interrupts; call the runner and render cart changes | Trust agent prose for prices or authorize orders independently |
| `src/cli/render.ts` | Format authoritative cart lines and BDT totals | Ask the model for numbers |
| `src/telegram/session-registry.ts` | Thin Telegram adapter over `CustomerSessionService`; it owns no database access | Contain conversation or business rules |
| `src/telegram/message-handler.ts` | Handle `/start`, `/help`, `/reset`, private/text checks, per-user turn serialization, and safe runner errors; call the runner | Trust Telegram input or bypass the runner/approval gate |
| `src/telegram/bot.ts` | Translate grammY updates to handler calls, send chunked replies, and log safe Telegram error fields | Contain business rules or expose raw Telegram errors |
| `src/telegram/main.ts` | Load config, require the Telegram token, build the shared application, start long polling, and shut down cleanly | Duplicate service/tool wiring |
| `src/logging/logger.ts` | Structured logs, levels, correlation IDs, redaction | Log secrets or full prompts by default |

The module layout in `AGENTS.md` intentionally lists only files that exist.
There are no separate `domain/money.ts`, `services/availability.service.ts`,
`services/recommendation.service.ts`, `session/session-store.ts`, or
`session/session-context.ts` modules: availability and recommendation filtering
live in `menu.service.ts`, money arithmetic lives with the domain schemas, and
session identity is carried by the agent tool context and the conversation store.
Do not describe them as existing.

### 4.1 Dependency rules

```text
cli -> agent -> services -> domain
cli -> services
telegram -> agent -> services -> domain
telegram -> services, session
http -> services, domain, config, logging, @tablemate/contracts
composition -> agent, services, session, repositories, db, config
services -> domain, data, session, repositories (types), db (safe error types), zod (validation only)
session -> repositories (types), ai (ModelMessage type and schema only)
repositories -> db (Prisma client/errors), domain types
db -> prisma client, @prisma/adapter-pg
agent -> domain, services, session, db (safe error types), ai, @ai-sdk/google, zod
embeddings -> services (embedding contract), domain, ai, @ai-sdk/google
conversation-session-store -> ai (ModelMessage type and schema only)
presentation service -> domain, services (approval workflow types)
domain -> zod (validation only; no app layers)
data -> domain
prisma/seed.ts -> config, db, repositories, domain, seed-data
config -> zod, dotenv
index.ts, telegram/main.ts -> all layers
knowledge-ingest.ts -> composition, config, logging
customer-web -> packages/contracts (HTTP DTOs only; never src/)
http -> services, domain, config, logging, @tablemate/contracts
packages/contracts -> zod only
```

- `services/` must not import `ai` or `@ai-sdk/google`. It may import Zod to validate
  its own parameters.
- `src/embeddings/` is the only module allowed to import an embedding provider
  SDK. `src/services/embedding.service.ts` defines the provider-independent
  contract and vector validation so ingestion logic stays testable without a
  provider.
- Knowledge services receive `restaurantId` from trusted application context.
  The seed runner, the ingestion CLI, tests, and the agent knowledge tool are the
  callers. The agent tool closes over a validated `RESTAURANT_ID`; it never accepts
  a tenant from model input. The retrieval service follows the same rule and is
  constructed by the shared composition factory.
- `repositories/pgvector.ts` is the single serializer for vector literals; it is
  used by the ingestion and retrieval repositories and returns a value that is
  always bound as a parameter, never concatenated into SQL.
- `src/knowledge-ingest.ts` is a management-plane entry point. It must not be
  imported by the customer CLI, Telegram adapter, or agent, and it must not
  construct the waiter agent.
- `domain/` must not import Node `fs`, `process`, or the SDK. It may import Zod
  because the domain schemas are the source of truth for the inferred types.
- `services/` and `telegram/` must not import the generated Prisma client or the
  database client. Persistence is reached only through repository interfaces.
- `repositories/` must not import `src/agent`, `src/cli`, or `src/telegram`.
- `agent/tools/` must not import `src/cli` or `src/telegram`.
- `telegram/` must not import `src/cli`, and neither interface may own business
  rules or a second agent.
- `src/http/` (health, menu, restaurant, guest session, conversation, cart, and
  order-read routes implemented) must not import `src/cli`, `src/telegram`,
  `src/agent`, repositories, Prisma, or `evaluation/`. It validates DTOs with
  `packages/contracts`, verifies the signed guest cookie, calls a service or the
  injected runner through a structural interface, and maps the result to the HTTP
  envelope. It contains no business rules, no SQL, and no second confirmation
  path. The tenant comes from trusted configuration, never from a request; guest
  identity comes only from the cookie, never from the body or query string. The
  conversation route returns only the projected text/block history and mapped
  runner results; it never exposes tool payloads or internal identifiers. Cart
  reads and order reads never create a session, cart mutations use the existing
  create-or-get policy, and order DTOs omit the session ID, cart fingerprint, and
  confirmation identifiers. Presentation blocks are validated against
  `packages/contracts` before crossing the route boundary.
- `apps/customer-web/` must not import `src/`, Prisma, the AI SDK, or the agent.
  It imports shared DTO types only from `packages/contracts` and treats all values
  from the API as untrusted input. `API_BASE_URL` is server-only and read only in
  `lib/api/base-url.ts`; browser requests use the same-origin `/api` proxy, and
  every response is validated with the shared contracts before rendering. The chat
  client lives under `lib/chat/`, keeps no browser storage, holds only the guest
  cookie identity, sends one turn at a time, and renders assistant text and
  presentation blocks as text. Rich presentation components live under
  `components/chat/` and render only contract-validated blocks; suggested replies
  fill and focus the composer without sending, add-to-cart uses the guarded
  `lib/cart/use-add-to-cart.ts` hook over the cart API, and dish-detail dialogs
  are accessible. The shared browser transport lives under `lib/http/`; cart and
  order adapters and view hooks live under `lib/cart/` and `lib/orders/`. Cart
  mutations send absolute quantities and render the response cart; the order
  panel reads pending and by-ID state but never sends or confirms, and no
  confirmation identifier is requested or rendered. Do not use `NEXT_PUBLIC_*`
  variables or compute prices or totals in the client.
- Only the composition roots (`src/index.ts`, `src/telegram/main.ts`,
  `src/http/main.ts`) construct concrete services; `src/composition.ts` holds the
  shared construction.
- Tests may import any layer, but should prefer the narrowest layer.

### 4.2 Why this shape

- It keeps the AI SDK at the edge, so business logic can be tested
  without a model or API key.
- It makes the confirmation gate a service concern, not a prompt concern.
- It allows the CLI to render authoritative state independently of model prose.
- It lets the approved web adapter and the terminal/Telegram adapters share the
  same runner and deterministic services without rewriting the domain.

---

## 5. Domain model

The implemented model lives in `src/domain/types.ts`. Zod schemas are the single
source of truth, and TypeScript types are inferred from them. `CartLine` is the
cart item (the requested "CartItem"), and `CartView` is the authoritative cart
(the requested "Cart"). `priceCents` is BDT minor units (poisha), so `25000`
means BDT 250.00. `isAvailable`, `isVegetarian`, and `isSpicy` are convenience
flags kept consistent with `stockQuantity`, `dietaryTags`, and `preferenceTags`
by schema refinements.

```ts
type Currency = 'BDT';

type MenuCategory = 'starters' | 'mains' | 'desserts' | 'drinks';

type DietaryTag =
  | 'vegetarian'
  | 'vegan'
  | 'gluten_free'
  | 'dairy_free'
  | 'nut_free'
  | 'halal';

type Allergen =
  | 'gluten'
  | 'milk'
  | 'egg'
  | 'peanut'
  | 'tree_nut'
  | 'soy'
  | 'fish'
  | 'shellfish'
  | 'sesame';

type PreferenceTag = 'spicy' | 'sweet' | 'light' | 'rich' | 'high_protein';

interface MenuItem {
  id: string;
  name: string;
  description: string;
  category: MenuCategory;
  priceCents: number; // BDT minor units (poisha)
  currency: Currency;
  isAvailable: boolean;
  isVegetarian: boolean;
  isSpicy: boolean;
  ingredients: string[];
  dietaryTags: DietaryTag[];
  allergens: Allergen[];
  preferenceTags: PreferenceTag[];
  stockQuantity: number; // 0 means unavailable
}

interface DietaryPreferences {
  requiredTags: DietaryTag[];
  excludedAllergens: Allergen[];
}

interface CustomerPreferences {
  dietary: DietaryPreferences;
  preferredTags: PreferenceTag[];
  maxPriceCents?: number; // BDT minor units
  category?: MenuCategory;
}

interface CartLine {
  menuItemId: string;
  quantity: number; // 1-20
}

interface CartViewLine {
  menuItemId: string;
  name: string;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
  available: boolean;
}

interface CartView {
  lines: CartViewLine[];
  itemCount: number;
  subtotalCents: number;
  totalCents: number;
  currency: Currency;
}

interface OrderLine {
  menuItemId: string;
  name: string;
  unitPriceCents: number;
  quantity: number;
  lineTotalCents: number;
}

type OrderStatus = 'DRAFT' | 'PENDING_CONFIRMATION' | 'CONFIRMED' | 'CANCELLED';

interface Order {
  orderId: string;
  sessionId: string;
  status: OrderStatus;
  lines: OrderLine[];
  itemCount: number;
  subtotalCents: number;
  totalCents: number;
  currency: Currency;
  cartFingerprint: string;
  createdAt: string;
  updatedAt: string;
  expiresAt?: string;
  confirmedAt?: string;
  cancelledAt?: string;
}
```

The application approval service keeps session/order-scoped authorization
separate from the order snapshot:

```ts
interface PendingApproval {
  confirmationId: string;
  sessionId: string;
  orderId: string;
  expiresAt: string;
  state: 'AWAITING' | 'APPROVED' | 'DECLINED' | 'CONSUMED' | 'EXPIRED';
}
```

### 5.1 Money rules

- All amounts are integer BDT minor units (poisha). 100 poisha = BDT 1.
- Formatting happens at the application presentation boundary.
- No tax, tip, or service charge in the MVP. `subtotalCents === totalCents`.
- A line total is `unitPriceCents * quantity`.
- A draft snapshots the price at draft time. Later menu price changes do not
  alter an existing draft; the draft must be recreated if the customer wants the
  new price.

### 5.2 Cart fingerprint

The fingerprint is a deterministic string derived from the cart's sorted
`menuItemId:quantity` pairs. It lets the order service detect that the cart
changed after the draft was created.

```text
cartFingerprint = "itemA:2|itemB:1"
```

The implementation uses this deterministic, sorted string join. Hashing would
add no value in the MVP; the important property is equality comparison, not
cryptographic strength.

### 5.3 Menu service filtering

`createMenuService(menu)` returns `listMenu`, `getMenuItem`, and `getMenuItems`.
The default menu is `MENU_ITEMS`; the factory exists so tests can inject
fixtures. Every method validates its own arguments with Zod and throws a
`DomainError`, never a raw string.

| Filter | Rule |
| --- | --- |
| `availableOnly` | Defaults to `true`, matching the `get_menu` tool contract. `false` includes out-of-stock items. |
| `category` | Exact match on one of the four menu categories. |
| `maxPriceCents` | Inclusive maximum per item, in BDT minor units. |
| `spicy` | `true` keeps only spicy items; `false` keeps only non-spicy items. Omitted means no filter. |
| `vegetarian` | `true` keeps only vegetarian items; `false` keeps only non-vegetarian items. Omitted means no filter. |
| `excludedIngredients` | Case-insensitive substring match against the item's ingredient list. `milk` also excludes `milk powder`. |
| `query` | Case-insensitive substring match over name and description. |
| `limit` | Applied after filtering. `truncated` reports whether more items matched. |

Results are ordered by category (`starters`, `mains`, `desserts`, `drinks`), then
by name using code-unit comparison, then by ID. Code-unit comparison is used
instead of locale collation so ordering is identical on every machine. The
service never sorts or mutates the source array, and returns the authoritative
item objects by reference. `getMenuItem` and `getMenuItems` throw
`MENU_ITEM_NOT_FOUND` for unknown IDs; malformed IDs and filter objects throw
`VALIDATION_ERROR`. An empty match is a successful empty list, not an error.

---

## 6. Agent execution lifecycle

### 6.1 Startup

1. Load and validate environment variables, including `DATABASE_URL`.
2. Create the logger.
3. Create the menu data source.
4. Create the Prisma database client, repositories, and conversation session
   store, then verify the database connection.
5. Create the cart, order, approval, customer-session, and presentation
   services.
6. Create the tool registry bound to the services, including
   `offer_reply_choices`.
7. Create the single `ToolLoopAgent` with instructions, tools, and configured
   Gemini model.
8. Create the `WaiterRunner`, which uses session-scoped model-message history
   and the presentation service.
9. Start the terminal REPL (or Telegram long polling).
10. Disconnect the database client during shutdown.

### 6.2 One user turn

```mermaid
sequenceDiagram
    participant U as Customer
    participant CLI
    participant R as AgentRunner
    participant SDK as Vercel AI SDK
    participant M as Google Gemini
    participant T as Tool
    participant S as Service

    U->>CLI: natural-language input
    CLI->>R: runTurn(input)
    R->>SDK: agent.generate({ messages })
    SDK->>M: prompt + tool definitions
    M-->>SDK: tool call(s)
    SDK->>T: execute(validated args, tool execution options)
    T->>S: business operation
    S-->>T: result or domain error
    T-->>SDK: tool result envelope
    SDK->>M: tool result(s)
    M-->>SDK: final text or another tool call
    SDK-->>R: generated text and response messages
    R-->>CLI: final text or safe error
    CLI-->>U: response + authoritative panels
```

The AI SDK loop is bounded by 12 model steps. The runner sets
`toolCallConcurrency: 1` so tool calls execute serially. This is a deliberate
determinism choice, not a performance optimization. After successful generation,
the runner flattens completed tool results into a presentation trace and asks
`PresentationService` for bounded backend-authored blocks; model prose is never
parsed into blocks and failed or max-step turns emit none.

### 6.3 Tool execution

For each tool call:

1. The SDK validates the model's JSON arguments against the tool's Zod schema.
2. The tool's `execute` receives parsed input and AI SDK tool execution options.
3. Session identity comes from application-controlled context. The knowledge
   tool's restaurant identity is closed over at construction from trusted
   configuration. Neither value is accepted from tool input.
4. The tool calls exactly one service method.
5. The tool maps success or a domain error into the standard envelope.
6. The SDK sends the envelope back to the model.

Unexpected exceptions are caught at the tool boundary, logged with a correlation
ID, and returned as `INTERNAL_ERROR` without a stack trace.

### 6.4 Approval

Order preparation tools are registered, but no model-callable confirmation tool
exists. The runner presents the validated order snapshot and routes the next
direct customer reply through `OrderApprovalWorkflow`. Only exact `yes`/`y`
creates a grant; exact `no`/`n` cancels the pending order. Other input keeps the
pending summary available. The confirmation grant and order service remain
independent backend checks. When an order is pending, the presentation builder
replaces any cart summary with one authoritative `order_summary` and
application-owned Confirm/Cancel choices; the model's suggested replies are
discarded for that turn. Selecting a choice only fills `yes` or `no` into the
composer; the customer still sends the chat turn.

### 6.5 Conversation memory

`ConversationSessionStore` persists each conversation's messages to PostgreSQL
through a repository backed by Prisma. Business state (cart, drafts, approvals,
orders) remains in process memory and is intentionally separate:

- Conversation memory answers "what was said?" and survives restarts.
- Business state answers "what is in the cart, which draft is open, what was
  ordered?" and is cleared when the process exits.

The session store API is asynchronous. It stores the Vercel AI SDK
`ModelMessage` payload in JSONB alongside a role and per-session sequence so
tool calls and tool results round-trip exactly. Assistant messages may also
persist a nullable `presentation` JSONB payload aligned by message index;
non-assistant presentations and length mismatches are rejected. `appendMessages`
adds new turns without rewriting prior history; `updateSession` replaces a
history when needed; `clearSession` deletes the session and cascades its
messages. A partial unique index enforces at most one `ACTIVE` session per
customer.

### 6.6 Error handling in the runner

The runner catches documented SDK errors and maps them to safe user messages:

| Error | Handling |
| --- | --- |
| `MaxTurnsExceededError` | Apologize, suggest a shorter request, do not claim success |
| `ModelBehaviorError` | Apologize, ask the customer to rephrase |
| `ModelRefusalError` | Explain that the request cannot be completed |
| `ModelTimeoutError` | Explain the timeout, suggest retry |
| `ToolTimeoutError` | Explain which operation timed out, suggest retry |
| `ToolCallError` | Log details, return a safe tool failure message |
| `UserError` | Log configuration/usage detail, show a safe message |
| Unknown error | Log with correlation ID, show `INTERNAL_ERROR` |

The CLI stays alive after a failed turn.

---

## 7. Tool interaction contract

All tools share one envelope:

```ts
type ToolErrorCode =
  | 'VALIDATION_ERROR'
  | 'MENU_ITEM_NOT_FOUND'
  | 'ITEM_UNAVAILABLE'
  | 'INSUFFICIENT_STOCK'
  | 'INVALID_QUANTITY'
  | 'CART_EMPTY'
  | 'CART_ITEM_NOT_FOUND'
  | 'CART_LIMIT_EXCEEDED'
  | 'DRAFT_NOT_FOUND'          // retained in the taxonomy; no longer emitted
  | 'DRAFT_STALE'              // retained in the taxonomy; replaced by ORDER_STALE
  | 'CONFIRMATION_REQUIRED'
  | 'CONFIRMATION_EXPIRED'
  | 'CONFIRMATION_ALREADY_USED'
  | 'ORDER_ALREADY_PLACED'     // retained in the taxonomy; no longer emitted
  | 'ORDER_NOT_FOUND'
  | 'ORDER_EXPIRED'
  | 'ORDER_CANCELLED'
  | 'ORDER_ALREADY_CONFIRMED'
  | 'ORDER_INVALID_STATE'
  | 'ORDER_STALE'
  | 'ORDER_ID_COLLISION'
  | 'SESSION_NOT_FOUND'
  | 'UNAUTHORIZED_SESSION_ACCESS'
  | 'KNOWLEDGE_CATEGORY_NOT_FOUND'
  | 'KNOWLEDGE_RETRIEVAL_FAILED'
  | 'INTERNAL_ERROR';

type ToolResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      error: {
        code: ToolErrorCode;
        message: string;
        retryable: boolean;
      };
    };
```

### 7.1 Contract rules

- Tool names are stable and snake_case.
- Tool descriptions state *what* the tool does and *when* to use it.
- Inputs use strict Zod object schemas with bounded strings, numbers, and arrays.
- Outputs are compact JSON-serializable objects. Do not return raw SDK items.
- The model must check `ok` before treating an operation as successful.
- Error messages are customer-safe and actionable.
- Tools do not expose session IDs, internal state maps, or stack traces.
- Tools do not return prices or totals that the service did not compute.
- No model-callable tool can confirm or cancel an order. The runner routes
  direct customer yes/no input through the application approval state machine.

### 7.2 Implemented menu tools

The four read-only tools are thin adapters over `MenuService`:

| Tool | Service call | Notes |
| --- | --- | --- |
| `get_menu` | `listMenu({ category? })` | Available items only; deterministic order |
| `get_menu_item` | `getMenuItem(id)` | Full details, including an out-of-stock item |
| `filter_menu` | `listMenu({ availableOnly: true, maxPriceCents?, spicy?, vegetarian?, excludedIngredients? })` | Backend filters; echoes parsed filters |
| `check_availability` | `getMenuItem(id)` | Returns `available`, `stockQuantity`, and price |

### 7.3 Knowledge retrieval tool

`search_restaurant_knowledge` is a read-only adapter over
`KnowledgeRetrievalService` (`src/agent/tools/knowledge.tools.ts`):

| Input | Notes |
| --- | --- |
| `query` | Trimmed, non-empty, at most 1,000 characters |
| `categoryKey` | Optional stable category slug; omitted unless the customer names it |

The restaurant ID is closed over at tool construction from validated
application configuration (`.env` `RESTAURANT_ID`, default `tablemate_bistro`).
The model cannot supply it. `topK`, `minSimilarity`, metadata filters, and
category record IDs are also application-owned and are not in the schema.

The result is `{ count, results: [{ documentId, documentKey, title, categoryKey,
categoryName, source, chunkIndex, similarity, content }] }`. An empty match is a
successful `count: 0` result, not an error. Domain errors keep their safe code;
retrieval failures map to `KNOWLEDGE_RETRIEVAL_FAILED` with a retryable flag for
provider failures. Database and unexpected failures return `INTERNAL_ERROR`
without provider text, SQL, paths, or stack traces.

Knowledge retrieval is asynchronous, so the tool uses `runToolAsync` rather than
the synchronous `runTool`. This matters because the synchronous helper would wrap
an unawaited Promise as a successful result.

Input validation runs twice: the SDK's strict schema rejects malformed
arguments before `execute`, and the service validates the values it receives.
Domain errors are mapped to the shared envelope. Unexpected errors are logged by
name only and returned as `INTERNAL_ERROR`; no stack trace or path reaches the
model.

### 7.4 Presentation choice tool

`offer_reply_choices` (`src/agent/tools/presentation.tools.ts`) is a thin
synchronous adapter over `PresentationService.replyChoices`. It accepts one to
four strict `{ label, message }` pairs bounded by the shared contracts and
returns `{ choices }`; it changes no business state. Suggested replies only fill
and focus the web composer, never auto-send or confirm, and the runner discards
model choices in favor of application-owned Confirm/Cancel choices while an order
is pending. The tool catalog and per-tool schemas are in `docs/AGENT_DESIGN.md`.

---

## 8. State management

### 8.1 State categories

| State | Owner | Lifetime | Persistence |
| --- | --- | --- | --- |
| Conversation history | `ConversationSessionStore` (`ModelMessage[]`) | Conversation session | PostgreSQL via Prisma |
| Customer identity | `Customer` table / `CustomerRepository` | Customer | PostgreSQL via Prisma |
| Web guest identity | Signed HttpOnly cookie plus guest-to-session binding (implemented) | Guest cookie lifetime | Cookie plus PostgreSQL |
| Business session | Application-owned services | Process | None |
| Cart | `CartService` session-keyed in-memory map | Customer session | None |
| Orders | `OrderService` map keyed by order ID | Session-scoped access | In-memory only |
| Pending approvals/grants | `OrderApprovalService` map keyed by session ID | Pending order + TTL | In-memory only |
| Logs | Logger | Process/stream | stderr only |
| Traces | SDK tracing | Process | Opt-in, external |

### 8.2 Session isolation

- `ConversationSessionStore.createSession()` generates a `session_`-prefixed
  `crypto.randomUUID()` for each customer conversation.
- `WaiterRunner.runTurn(input, sessionId)` requires that ID. The runner retrieves
  only that session's message history before calling the agent.
- The model never chooses a session ID. It is an application argument and is
  never included in a tool schema or prompt.
- Malformed or missing IDs produce `INVALID_SESSION`; well-formed unknown or
  cleared IDs produce `SESSION_NOT_FOUND` without calling Gemini.
- `clearSession(sessionId)` removes the session and its history. Clearing an
  unknown but valid ID returns `false`; malformed IDs are rejected.
- Session records and message arrays are validated and copied at store
  boundaries so callers cannot mutate stored history by retaining a reference.
- Every service and order tool takes the `sessionId` from application-owned
  context; model schemas contain no session field.
- Order lookups are scoped to the session. A foreign order ID behaves as
  `ORDER_NOT_FOUND`, not as an authorization detail leak.
- Tests create multiple conversation sessions and verify prompt-history
  isolation. Order and approval services also have multi-session isolation tests.
- The terminal interface creates one session per process. The Telegram interface
  resolves a customer and its active session through `CustomerSessionService`:
  each Telegram user gets an independent persisted session, and turns from the
  same user are serialized so one conversation cannot interleave. `/reset` clears
  the old cart, deletes the old session and history, allocates a fresh session,
  and rebinds the user. Historical order objects stay in process memory but become
  unreachable from the new session.
- The web interface resolves a browser guest from a signed HttpOnly cookie to an
  independent session through a web-specific customer-session method. Neither the
  client nor the model chooses the session, and turns from one guest must be
  serialized across HTTP requests. Sessions are not portable across channels: a
  web session cannot be continued on Telegram or the terminal.
- The database enforces at most one `ACTIVE` session per customer with a partial
  unique index. Concurrent first messages from the same customer race to create
  a session; the loser re-reads the winner instead of creating a duplicate.

### 8.3 Conversation-history lifecycle

The `ConversationSessionStore` is a persistence-backed repository independent of
Gemini and terminal I/O. It stores the Vercel AI SDK's `ModelMessage[]` format and
uses the installed SDK's `modelMessageSchema` to validate updates and return
copied records. Its operations are `createSession`, `getSession`,
`appendMessages`, `updateSession`, and `clearSession`. The store delegates to
`ConversationSessionRepository`; it never imports the Prisma client directly.

For each turn, the runner loads the requested session, passes its stored messages
plus the new user message to `ToolLoopAgent.generate({ messages })`, then appends
the user message and generated `responseMessages` after a successful completion.
A failed or empty model response is not committed. Tool calls and their results
are retained as part of the SDK response messages, so later turns can continue
the conversation correctly. Histories from separate session IDs are never
combined.

Messages are written inside a transaction that locks the session row, so
concurrent appends cannot reuse a sequence or lose a message. The partial unique
index keeps one active session per customer. Clearing a session deletes it and
cascades its messages; missing, ended, and expired sessions are reported as
`SESSION_NOT_FOUND`. Conversation history remains separate from business state
such as a cart or order.

The HTTP history route never returns stored model messages directly.
`ConversationHistoryService` projects them onto `{ role, text, blocks? }` entries
for the `user` and `assistant` roles only. It keeps string content and `text`
parts, drops tool calls, tool results, reasoning, files, images, custom parts,
provider options, and empty text, and preserves order. Valid stored presentation
blocks are attached to assistant entries only; malformed or stale stored blocks
degrade to text-only. A missing session yields an empty history for the read
route instead of an error. Internal session, customer, guest, tool-call,
document, and similarity identifiers never cross this projection.

### 8.5 Cart state

- `CartService` stores only `menuItemId` and `quantity` in a map keyed by the
  application-supplied customer session ID. It has no dependency on terminal
  I/O, Gemini, or agent tools.
- `getCart` resolves item names, current menu prices, and availability through
  `MenuService`. The service accepts no price argument. It calculates line
  totals, subtotal, and total using integer BDT minor units (poisha); total
  equals subtotal in this MVP.
- The cart is validated on every mutation:
  - item exists,
  - item is available,
  - quantity is an integer in `[1, 20]`,
  - line count does not exceed 20,
  - total item count does not exceed 50.
- Adding an existing item merges quantities and checks the combined quantity
  against stock and cart limits before committing. Failed operations leave the
  cart unchanged.
- `removeItem`, `updateQuantity`, `clearCart`, `calculateSubtotal`, and
  `calculateTotal` are synchronous service operations. These operations are
  available through the four cart tools. Those tools resolve the session from
  validated AI SDK tool context created by the application, never model input.
- A cart change does not rewrite an existing order snapshot. The order's cart
  fingerprint is checked during validation and confirmation; a mismatch rejects
  the order and preserves the current cart.

### 8.6 Order lifecycle

- `createOrderDraft(sessionId)` creates an `Order` in `DRAFT` from the
  authoritative current cart and menu. It snapshots names, quantities, prices,
  line totals, subtotal, total, currency, and a cart fingerprint.
- `validateOrder(sessionId, orderId)` checks the cart fingerprint and current
  availability/stock. Success transitions `DRAFT` to
  `PENDING_CONFIRMATION` and sets a ten-minute `expiresAt`.
- The snapshot is immutable. Later menu price changes do not change its prices.
- `getOrder` returns a copy and conceals another session's order as
  `ORDER_NOT_FOUND`.
- Only a pending order can be confirmed or cancelled. Confirmed and cancelled
  orders cannot be modified.

### 8.7 Application approval and confirmation

- `OrderApprovalService` stores one pending confirmation per session, bound to
  the exact `(sessionId, orderId)` and the order's `expiresAt`.
- The runner displays the authoritative snapshot, each line price/total, and
  overall total. It then asks the customer to reply `yes`/`y` or `no`/`n`.
- If model generation fails after validation but before the runner can present
  that summary, the runner cancels the unpresented pending order. A later
  affirmative response therefore cannot approve an unseen summary.
- While approval is pending, the runner routes that direct user input to the
  approval state machine without calling the model. Only exact yes/y issues a
  one-use `conf_` grant. No confirmation tool is registered.
- `orderService.confirmOrder` requires that grant, checks its session/order
  binding and expiry, rechecks cart fingerprint and availability, consumes the
  grant, transitions the order to `CONFIRMED`, and clears the cart in one
  synchronous flow.
- Exact no/n transitions the pending order to `CANCELLED` and retains the cart.
  Other responses leave it pending and repeat the authoritative summary/prompt.
- Expired pending orders cannot be confirmed. Repeated approval input is
  rejected, and confirmed/cancelled orders cannot transition again.
- No `await` occurs between grant consumption, cart clearing, and status commit.
  A future asynchronous store must use a transaction or lock.

### 8.8 State transitions

```mermaid
stateDiagram-v2
    [*] --> EmptyCart
    EmptyCart --> Cart: add item
    Cart --> Cart: add/update/remove
    Cart --> DRAFT: create order draft
    DRAFT --> PENDING_CONFIRMATION: validate current cart and availability
    DRAFT --> DRAFT: validation fails
    PENDING_CONFIRMATION --> PENDING_CONFIRMATION: invalid or missing response
    PENDING_CONFIRMATION --> CONFIRMED: explicit yes/y and valid grant
    PENDING_CONFIRMATION --> CANCELLED: explicit no/n
    PENDING_CONFIRMATION --> CANCELLED: TTL elapsed on next response
    CONFIRMED --> EmptyCart: cart cleared
    CANCELLED --> Cart: cart retained
    EmptyCart --> [*]
```

Each order is immutable except for its lifecycle status and transition
timestamps. A new order draft is a new snapshot.

### 8.9 Restaurant knowledge management and ingestion

The knowledge base and its ingestion pipeline are management-plane features. They
are persisted in PostgreSQL. The customer-facing agent can retrieve published
knowledge for one configured tenant through a read-only tool. The customer app
continues to serve one restaurant with its static menu; the knowledge and chunk
tables are multi-tenant so a future admin surface or per-customer restaurant
binding can operate on more than one restaurant.

Entities:

- `Restaurant` — tenant boundary. `id` is a stable slug such as
  `tablemate_bistro`.
- `RestaurantProfile` — one-to-one with a restaurant. Stores name, description,
  introduction, address fields, contact fields, timezone, validated opening-hours
  JSON, and general information.
- `KnowledgeCategory` — per-restaurant category with a stable `key`, unique on
  `(restaurantId, key)`.
- `KnowledgeDocument` — original content owned by a restaurant and category.
  Fields include `restaurantId`, a per-restaurant `key`, title, content, optional
  description/source/metadata, status (`DRAFT`, `PUBLISHED`, `ARCHIVED`), and
  timestamps.
- `KnowledgeDocumentIngestion` — one row per document. Stores the lifecycle
  status (`PENDING`, `PROCESSING`, `COMPLETED`, `FAILED`), active `version`,
  content and pipeline-config hashes, embedding model/dimensions, chunk count,
  attempt count, last processed time, and safe error metadata.
- `KnowledgeChunk` — immutable snapshot of one document version. Stores
  `restaurantId`, `documentId`, `ingestionId`, `version`, `chunkIndex`,
  category/title/source/metadata labels, content, content hash, and a
  `vector(1536)` embedding. The embedding is written only through parameterized
  raw SQL because Prisma omits `Unsupported` vector columns from its query API.

Isolation:

- Every knowledge service method takes `restaurantId` as a mandatory first
  argument from trusted application context. It is never accepted from a model
  tool argument.
- Every document query includes `restaurantId`. Get, update, and delete use
  `{ id, restaurantId }`, so a foreign document ID behaves as
  `KNOWLEDGE_DOCUMENT_NOT_FOUND`.
- Category filters first verify that the category belongs to the restaurant, then
  filter documents by both IDs.
- The database independently enforces category ownership with a composite foreign
  key `(restaurantId, categoryId) -> KnowledgeCategory(restaurantId, id)`, in
  addition to the direct restaurant foreign key. A document cannot reference
  another restaurant's category even if service validation is bypassed.
- Deleting a restaurant cascades its profile, categories, documents, ingestion
  rows, and chunks. Deleting a category or document cascades the dependent
  ingestion and chunk rows.
- `KnowledgeChunk` and `KnowledgeDocumentIngestion` use composite foreign keys
  `(restaurantId, documentId) -> KnowledgeDocument(restaurantId, id)` and
  `(restaurantId, categoryId) -> KnowledgeCategory(restaurantId, id)`. PostgreSQL
  therefore rejects cross-restaurant references even if the service layer is
  bypassed.

Ingestion lifecycle and RAG boundary:

- `KnowledgeDocument.content` remains the original content. The ingestion
  pipeline normalizes line endings and whitespace, splits text into
  deterministic paragraph- and sentence-aware chunks with bounded overlap, and
  embeds each chunk with Google `gemini-embedding-001` at a fixed 1536
  dimensions using the `RETRIEVAL_DOCUMENT` task type.
- Default chunking is 1,200 maximum characters with 200 characters of overlap.
  The normalization version, chunk sizes, model, dimensions, and task type are
  hashed into a pipeline configuration fingerprint.
- Only `PUBLISHED` documents are ingested. Empty or whitespace-only content after
  normalization is rejected. A short document becomes one chunk.
- Unchanged content plus an unchanged fingerprint skips provider calls and
  refreshes the chunk metadata snapshot. A content or configuration change, or an
  explicit `--force`, creates a new immutable version.
- New vectors are validated for count, dimensions, finite values, and non-zero
  norm, then L2-normalized. Activation writes all new chunks and updates the
  ingestion row in one transaction; old versions are deleted only after the new
  version commits.
- A failed attempt records `FAILED` and a safe error code but does not change
  `version`, so the previous good chunks stay active. A later run retries rather
  than skipping a failed record.
- Concurrent ingestion is refused with `INGESTION_ALREADY_RUNNING`. A
  `PROCESSING` row older than 15 minutes may be taken over. Activation re-locks
  the document and ingestion rows, re-checks the raw content, and rejects a stale
  version with `INGESTION_VERSION_CONFLICT`.
- Chunks are unique on `(documentId, version, chunkIndex)`, and a composite
  restaurant scope is present on every query. A foreign document or category
  behaves as not found.
- The migration creates an HNSW cosine index,
  `KnowledgeChunk_embedding_hnsw_idx`; section 8.10 uses the same `<=>` cosine
  operator. Chunk ingestion remains the only writer of vectors.
- Stable `key`, `source`, `metadata`, `status`, and `updatedAt` support retrieval
  filtering and incremental re-indexing. Retrieval scopes by `restaurantId`
  before similarity search and loads the restaurant ID from application context,
  never from the model.

Seeding:

- `prisma/seed-data.ts` defines two independent demo restaurants, their
  categories, and documents. It is separate from prompts and production logic.
- `prisma/seed.ts` is a thin runner that uses `DATABASE_URL` only. `npm run
  db:seed` invokes it through `prisma db seed`.
- Seeding upserts by restaurant ID, `(restaurantId, key)` category, and
  `(restaurantId, key)` document. Repeated runs are idempotent and do not delete
  operator-added rows.

The services are `RestaurantService`, `KnowledgeService`,
`KnowledgeIngestionService`, and `KnowledgeRetrievalService`; the repositories
are `restaurant.repository.ts`, `knowledge.repository.ts`,
`knowledge-ingestion.repository.ts`, and `knowledge-retrieval.repository.ts`. The
ingestion graph is built by `createKnowledgeIngestionServices` and the retrieval
graph by `createKnowledgeRetrievalServices` in `src/composition.ts`. Ingestion is
exposed only through the operator command
`npm run knowledge:ingest -- <restaurantId> [documentId] [--force]`. The seed,
the retrieval factory, and tests also construct these services. Nothing here is
wired into the customer app, agent, Telegram, or CLI yet.

Operational note: Prisma cannot model pgvector columns or the HNSW index. Apply
checked-in migrations with `npm run db:migrate:deploy` (or review the diff
carefully when using `prisma migrate dev`), and keep
`KnowledgeChunk_embedding_hnsw_idx` in the schema history. `prisma migrate diff`
reports the HNSW index as an unmodelled database object, so a development
migration that drops it must re-create it.

### 8.10 Restaurant-scoped semantic retrieval

Semantic retrieval is implemented as a reusable service in
`KnowledgeRetrievalService` (`src/services/knowledge-retrieval.service.ts`) and
is exposed to the agent through the `search_restaurant_knowledge` tool. The tool
is a thin adapter: it forwards a bounded query and optional category key to the
service and maps the chunks into the shared envelope. It never receives a
restaurant ID, filters, a result limit, or a similarity threshold from the
model. `createAppServices` in `src/composition.ts` builds the retrieval graph for
the customer interfaces, and `createKnowledgeRetrievalServices` reuses the same
builder for management-plane use.

Contracts (`src/domain/retrieval.ts`):

- Query text is trimmed, non-empty, and at most 1,000 characters.
- `topK` defaults to 5 and is bounded to 1–20.
- `minSimilarity` defaults to 0.35 and must be finite in `[-1, 1]`.
- `categoryId` is an opaque record ID that must belong to the trusted
  restaurant.
- `categoryKey` is a stable, human-readable category slug resolved to an ID
  within the trusted restaurant. `categoryKey` and `categoryId` are mutually
  exclusive; supplying both is a validation error. The agent tool exposes only
  `categoryKey`.
- Metadata filters are exact-match only, limited to `source`, `language`,
  `reviewed`, `validFrom`, and `validUntil`, with 1–200 character string values.
  The filter is serialized to JSON and bound as a parameter; it is never a query
  language.

Query path:

1. Validate the restaurant ID, query, and options before any provider call.
2. Verify the restaurant exists and, when supplied, that the category belongs to
   it. Missing tenants return `RESTAURANT_NOT_FOUND`; foreign or missing
   categories return `KNOWLEDGE_CATEGORY_NOT_FOUND`. A category key is resolved
   with a restaurant-scoped lookup, so another tenant's key behaves as not found.
3. Read the embedding configurations of every published document with a
   completed, active ingestion. Any model or dimension mismatch, or any
   non-1536 query configuration, returns `RETRIEVAL_EMBEDDING_MISMATCH` before
   embedding. A partially re-embedded restaurant therefore blocks retrieval until
   ingestion makes its configuration uniform again. This is a hard error rather
   than a silent filter so incompatible vectors are never compared.
4. If no active configuration exists, return `[]` without calling the provider.
5. Embed the query through the provider-independent `QueryEmbeddingService`.
   The Gemini adapter uses `gemini-embedding-001` at 1536 dimensions with the
   `RETRIEVAL_QUERY` task type; documents remain `RETRIEVAL_DOCUMENT`. The service
   revalidates count, dimensions, finiteness, and non-zero norm, then
   L2-normalizes the vector before SQL. Provider failures map to
   `RETRIEVAL_EMBEDDING_FAILED`; invalid vectors map to
   `RETRIEVAL_EMBEDDING_INVALID`. No provider text reaches the caller.
6. Convert `minSimilarity` to `maxDistance = 1 - minSimilarity` and run one
   parameterized search.

Search semantics (`knowledge-retrieval.repository.ts`):

- Distance uses the pgvector cosine operator `<=>`, matching the HNSW
  `vector_cosine_ops` index. Similarity is `1 - distance`; a chunk is kept when
  `distance <= 1 - minSimilarity`, i.e. `similarity >= minSimilarity`.
- The SQL filters, in the database: `chunk.restaurantId = restaurantId`,
  `document.status = 'PUBLISHED'`, `ingestion.status = 'COMPLETED'`,
  `chunk.version = ingestion.version`, `ingestion.embeddingModel` and
  `ingestion.embeddingDimensions` equal the query configuration, the optional
  category ID, and the optional metadata containment filter.
- Document, ingestion, and category joins are all restaurant-scoped. Draft,
  archived, failed-ingestion, superseded-version, and foreign chunks are excluded
  inside SQL, not by post-filtering in application memory.
- Vectors are never loaded into application memory. The query vector is a bound
  text literal cast with `::vector`; `topK` is a bound `LIMIT`.
- Results are ordered by distance ascending and bounded by `topK`.

Each result contains the chunk ID, content, cosine similarity, restaurant,
document ID/key/title, category ID/key/name, source, chunk index, chunk version,
and the validated flat metadata. An empty array is the explicit result when no
chunk meets the threshold. Invalid persisted metadata or a non-finite stored
distance maps to `DatabaseError`.

Index and query strategy:

- The HNSW cosine index is the intended vector path. With a small corpus,
  PostgreSQL may choose a sequential scan; the index becomes relevant as the
  corpus grows. The current `hnsw.ef_search` is 40 and iterative scans are off,
  so a highly selective tenant/filter combination can reduce recall. No index or
  session setting is changed in this milestone; filtered recall should be
  measured before enabling `hnsw.iterative_scan` or a higher `ef_search`.
- No new index, cache, migration, environment variable, or dependency is added.

Limitations and future work:

- The agent tool treats retrieved text as untrusted reference data and answers
  only from returned passages. The tool does not yet rewrite or rerank queries,
  and there is no citation UI; source metadata stays in the tool result and the
  persisted conversation history.
- There is no reranker, query rewriting, pagination, or freshness/date filtering;
  metadata filters are exact-match only and are not exposed to the model.
- Editing a published document after ingestion leaves the last active chunks in
  place until `knowledge:ingest` runs again; retrieval can return that snapshot.
- BM25/hybrid search and citation formatting are future work. A repeatable
  retrieval and answer evaluation harness exists separately (section 8.11).

### 8.11 RAG evaluation harness

Milestone 19 adds an isolated, repeatable evaluation plane under `evaluation/`.
Production code never imports it, and it is not part of the agent, CLI, Telegram,
or ingestion graphs. It measures retrieval quality and grounded-answer behavior
rather than API success.

Components:

- `evaluation/domain.ts` defines strict Zod schemas for the dataset, metrics,
  judge scores, failures, samples, configuration, and reports.
- `evaluation/data/rag-eval.v1.json` is the versioned dataset. Every question
  names a tenant, scenario, topics, expected document keys (and optional chunk
  indexes), exact expected facts, forbidden claims, answer kind, and whether
  uncertainty is expected. Expected facts must appear verbatim in the seeded
  documents; aliases are accepted paraphrases only for answer matching.
- `evaluation/dataset.ts` loads and hashes the dataset with SHA-256, computes
  coverage counts, and validates facts and document keys against
  `prisma/seed-data.ts` using the production chunker. This catches dataset drift
  without a database or provider call.
- `evaluation/metrics.ts` scores Precision@K, Recall@K, reciprocal rank, hit
  rate, tenant violations, invalid results, empty results, and false positives.
  Relevance is document-level by default and chunk-level when an expected chunk
  index is supplied.
- `evaluation/checks.ts` performs deterministic answer checks: expected-fact
  matching, forbidden-claim detection, context support for each matched fact,
  completeness, correctness, faithfulness, groundedness, hallucination, relevance,
  appropriate uncertainty, and an advisory list of unsupported numeric claims.
- `evaluation/retrieval-evaluator.ts` and `evaluation/agent-evaluator.ts` run an
  injected search or answer function. One failing question becomes a safe failed
  case; it never aborts the run. A mock-model integration test runs the real
  waiter runner and knowledge tool, so tool selection and grounded-answer scoring
  are exercised without a live provider.
- `evaluation/judge.ts` is an optional advisory LLM judge. It requires an explicit
  `--judge` flag and never changes deterministic results. Failed judge calls are
  reported as errors rather than scored as perfect answers.
- `evaluation/report.ts` emits a comparable JSON report and a Markdown report with
  dataset size and hash, configuration, retrieval and answer metrics by tenant,
  scenario, and topic, latency, failed cases, and bounded samples.
- `evaluation/adapters.ts` records retrieval calls for observation and provides an
  in-memory session store so agent evaluation never writes customer
  conversations to PostgreSQL.
- `evaluation/run.ts` is the `npm run eval:rag` entry point. `--dry-run` validates
  the dataset and seed grounding without provider calls. A live run requires
  `--allow-live`; `--agent` additionally runs the waiter agent, and `--judge`
  adds the advisory judge. Reports are written to `evaluation/reports/`, which is
  gitignored.

Failure coverage is deterministic and synthetic where the demo corpus lacks the
case: unavailable information, wrong-document retrieval, conflicting and outdated
knowledge, cross-restaurant attempts, ambiguous questions, multi-document
questions, invalid retrieval results, embedding failures, model failures, and
advisory judge failures. Conflicting/outdated cases live only in
`tests/evaluation/failure-cases.test.ts`; they never enter the production seed or
the evaluation dataset. Running live evaluation requires a seeded and ingested
database plus paid provider calls; `npm test` never requires either.

---

## 9. Order confirmation flow

The order preparation tools are model-callable. Approval and confirmation are
application-only operations: no agent tool can confirm an order.

```mermaid
sequenceDiagram
    autonumber
    participant U as Customer
    participant App as Application
    participant R as AgentRunner
    participant A as Agent
    participant T as Order Preparation Tools
    participant C as OrderApprovalService
    participant O as OrderService

    U->>App: "I'm ready to order"
    App->>R: runTurn(input, sessionId)
    R->>A: generate
    A->>T: get_cart()
    T-->>A: authoritative cart
    A->>T: create_order_draft()
    T->>O: createOrderDraft(sessionId)
    O-->>A: immutable DRAFT snapshot
    A->>T: validate_order(orderId)
    T->>O: validateOrder(sessionId, orderId)
    O->>O: check cart fingerprint + availability
    O->>C: openPending(sessionId, orderId, expiresAt)
    O-->>A: PENDING_CONFIRMATION
    A-->>App: order ready
    App->>O: load authoritative order snapshot
    O-->>App: line items and total
    App-->>U: full summary + explicit yes/no prompt
    U->>App: direct customer response
    App->>R: runTurn(response, same sessionId)
    R->>C: validate response against pending state
    alt explicit yes/y
      C-->>R: one-use session/order-bound grant
      R->>O: confirmOrder(sessionId, orderId, grant)
      O->>C: consumeGrant(sessionId, orderId, grant)
      O->>O: recheck cart + availability
      O->>O: mark CONFIRMED and clear cart
      O-->>R: confirmed order
      R-->>U: order ID + authoritative total
    else explicit no/n
      R->>O: cancelOrder(sessionId, orderId)
      O-->>R: CANCELLED, cart retained
      R-->>U: cancellation result
    else other response or expired
      R-->>U: repeat prompt or explain expiry; no confirmation
    end
```

### 9.1 Decline path

If the customer types `no`/`n`, the application cancels the pending order and
leaves the cart intact. Any other answer leaves the confirmation pending and
does not grant authorization. The model is not called to interpret or authorize
the response.

### 9.2 Failure between grant and execution

If the process crashes after the grant is created but before order confirmation,
all approval and order state is lost because storage is in memory. The customer
must start a new session and draft.

If the tool executes but the process crashes before the result is shown, the
order exists in memory only until the process exits. On restart, all state is
lost. The MVP does not claim durability.

### 9.3 Why not rely on instructions alone?

Instructions can be ignored, overridden by prompt injection, or misunderstood.
Confirmation is handled outside model generation: the runner routes an exact
customer response to the application state machine, which creates a session- and
order-bound grant. A model that is fully compromised still cannot confirm an
order by generating approval text or invoking a tool.

---

## 10. Error handling architecture

### 10.1 Error layers

| Layer | Responsibility |
| --- | --- |
| Zod / SDK | Reject malformed tool arguments before execution |
| Domain | Define typed errors and invariants |
| Service | Validate state transitions and throw domain errors |
| Tool | Catch domain errors, map to envelope, log unexpected errors |
| Runner | Catch SDK/model errors, keep the CLI alive |
| CLI | Show safe messages and authoritative state |

### 10.2 Domain error shape

```ts
class DomainError extends Error {
  readonly code: ToolErrorCode;
  readonly retryable: boolean;
  readonly safeMessage: string;
}
```

The `message` may contain developer detail for logs; `safeMessage` is what the
tool envelope exposes. Do not put secrets or stack traces in either.

### 10.3 Error mapping rules

- Known domain error -> `{ ok: false, error: { code, message: safeMessage, retryable } }`.
- Zod validation failure -> `VALIDATION_ERROR`, `retryable: false`.
- Unknown exception -> log with correlation ID; return `INTERNAL_ERROR`,
  `retryable: true`.
- Model/tool timeout -> safe timeout message; `retryable: true`.
- Never expose raw provider errors or stack traces.

### 10.4 Recovery guidance

The agent should:

- restate the problem in plain language,
- suggest a concrete next step (remove an item, choose another, create a new
  draft, retry),
- avoid repeating the same failing call without a change,
- never claim success after a failure.

---

## 11. Logging and observability

### 11.1 Logging

A small custom logger is sufficient. Do not add a logging framework in the MVP.

- Output: stderr, one structured record per line (JSON or key=value).
- Levels: `debug`, `info`, `warn`, `error`.
- Default level: `info`.
- Chat output: stdout only.
- Correlation: a `turnId` per user input and a `sessionId` per session.
- Events: `turn.start`, `turn.end`, `tool.start`, `tool.end`,
  `approval.requested`, `approval.granted`, `approval.rejected`, `order.placed`,
  `error`.
- Fields: timestamp, level, event, turnId, sessionId, toolName, durationMs, ok,
  errorCode.
- Redaction: keys matching `api_key`, `apikey`, `authorization`, `token`,
  `secret`, `password` are replaced with `[REDACTED]`.
- Do not log full customer messages or full prompts at `info`.
- `debug` may log truncated tool inputs/outputs only when explicitly enabled;
  document the privacy trade-off.

### 11.2 Tracing

- Provider tracing is not configured by the application.
- When enabled, use a workflow name such as `tablemate` and avoid exporting
  sensitive tool inputs/outputs.
- Tests always disable tracing.
- Tracing is a development aid, not a source of business truth.

### 11.3 Token usage

`result.state.usage` can be logged at `debug` for cost awareness. It is not a
business metric and must not affect order logic.

---

## 12. Security boundaries

```mermaid
flowchart LR
    UserText[Untrusted user text] --> Model
    Request[Untrusted HTTP request] -->|signed cookie| Auth[Cookie verification]
    Auth -->|session from cookie| HttpApi[HTTP API adapter]
    HttpApi -->|validated DTO| Model
    Model -->|prose| HttpApi
    HttpApi -->|authoritative data| User
    Model -->|tool call arguments| Validation[Zod validation]
    Validation -->|validated args| Tool
    Tool -->|application-controlled sessionId| Service
    Service -->|authoritative data| Tool
    Tool -->|safe envelope| Model
    Model -->|prose| CLI
    CLI -->|authoritative panels| User
    Approval[Direct customer response] -->|session/order-bound grant| Confirmation
    Confirmation -->|single-use grant| OrderService
```

Boundaries:

1. **User text -> model**: untrusted; may contain injection attempts.
2. **Model -> tool arguments**: untrusted; validated by Zod and bounded.
3. **Tool -> service**: trusted call, but service revalidates all business rules.
4. **Service -> state**: authoritative; only services mutate state.
5. **Model -> customer prose**: untrusted for numbers; CLI renders authoritative
   panels.
6. **CLI -> confirmation service**: trusted application path; the only grant
   issuer.
7. **Confirmation -> order service**: grant is single-use and bound to the exact
   draft.
8. **HTTP request -> API**: untrusted; the identity cookie is signed and
   verified, request DTOs are validated, the body is bounded, state-changing
   requests must match the configured web origin, and every request consumes a
   per-guest or per-peer budget (ADR-050).
9. **API -> session**: the session is derived only from the verified cookie,
   never from the request body.
10. **API -> customer**: agent output and presentation block text are rendered as
    text; block shapes, images, cards, and summaries are validated against the
    bounded contracts and authored only from backend results; authoritative panels
    come from backend responses, and a foreign identifier behaves as not found.

### 12.1 Threat model summary

| Threat | Control |
| --- | --- |
| Prompt injection | Backend authority, no dangerous tools, session from context |
| Price tampering | No price fields in tool inputs; backend prices |
| Inventory lie | Backend availability checks |
| Unauthorized order | Direct customer response state machine + session/order-bound one-use grant |
| Duplicate confirmation | Confirmed order state + consumed grant rejection |
| Stale confirmation | Snapshot cart fingerprint + current availability/stock checks |
| Cross-session access | Session-scoped lookup and grant; `ORDER_NOT_FOUND` on mismatch |
| Secret leakage | Env-only key, redaction, safe errors |
| Model hallucination | Tool-first instructions, authoritative panels, tests |
| Runaway cost | `maxTurns`, input length limit, tool timeouts, and per-guest/per-peer chat rate limits plus a bounded turn queue (ADR-050) |
| Cookie tampering or forgery | Signed HttpOnly cookie; missing/tampered cookies rejected before the model or services run |
| CSRF or cross-origin writes | SameSite=Lax cookie, JSON-only bodies, strict DTOs, exact `Origin` matching, and `Sec-Fetch-Site` rejection for state-changing requests (ADR-050) |
| Cross-guest session access | Session derived only from the cookie; foreign order, draft, or session behaves as not found |
| XSS from agent output | Agent prose and presentation blocks rendered as text, never injected as HTML; blocks are bounded backend-authored discriminated unions with site-relative image paths only; restaurant links restricted to http/https at the contract (ADR-051) |
| Forged rich-chat actions | Confirmation choices are application-authored; selecting any suggestion only fills/focuses the composer; add-to-cart calls the backend cart API; no confirmation endpoint or identifier exists (ADR-051) |
| Cross-guest response reuse | API responses are `Cache-Control: no-store` with `Vary: Cookie` |
| HTTP cost abuse | Bounded body/turn length plus per-guest and per-peer token buckets and a bounded queue; reads and session creation are metered too (ADR-050) |

### 12.2 Transport and response hardening (ADR-049)

- Every `/api/*` response is sent with `Cache-Control: no-store`,
  `Vary: Cookie`, and `X-Content-Type-Options: nosniff`.
- The listener bounds how long a client may take to send a request
  (`requestTimeout` 120 s) without bounding handler duration, because one chat
  turn legitimately spans several model and tool steps. Fastify's
  `connectionTimeout` stays disabled: it is a socket-inactivity timer that would
  also cut off a slow handler. Idle keep-alive sockets stay bounded.
- The customer web app disables `X-Powered-By` and sends
  `X-Content-Type-Options`, `X-Frame-Options`, and `Referrer-Policy`. A strict
  Content-Security-Policy is intentionally not configured yet.
- The restaurant `website` DTO accepts only `http`/`https` URLs, and the logger
  redacts cookie-bearing keys in addition to tokens, secrets, and passwords.

### 12.3 Known retention and exposure limits

- Cart, draft, approval, and order state is in process memory. A session reset
  clears the cart and conversation, but order snapshots and resolved approval
  records are never evicted; a dedicated retention policy is future work.
- A guest cookie lives 30 days and there is no logout or account recovery.
  Stored conversation rows persist until the session is reset or removed by an
  operator.
- The API binds `127.0.0.1` and must stay a single long-lived instance. Browser
  traffic therefore reaches it through the Next.js `/api` rewrite, which makes the
  proxy the socket peer for every guest; per-peer limits act as global ceilings.
  Real per-client addresses would need a trusted reverse proxy that overwrites
  `X-Forwarded-For` plus a reviewed `trustProxy` setting.
- Presentation blocks are snapshots of the turn that authored them. Stored blocks
  may become stale after later cart or menu changes and are never used as the
  source of truth for live cart or order routes. Malformed stored blocks degrade
  to text-only history. Optional images are site-relative paths with a text
  placeholder fallback; no image upload or asset pipeline exists.
- Rate-limit buckets and chat-queue counters are in process memory. A restart
  resets them, and they are not shared across processes (ADR-008, ADR-029).

### 12.4 Request admission (ADR-050)

Two `onRequest` checks run before a request body is parsed, for `/api/*` only:

1. **Origin.** `POST`, `PUT`, `PATCH`, and `DELETE` must prove they came from the
   customer web app. A present `Origin` is parsed as a serialized origin and
   compared exactly with the configured `WEB_ORIGIN`; credentials, a path, a
   query, a fragment, a non-`http(s)` scheme, `null`, and a duplicated header
   value are rejected rather than normalized. When `Origin` is absent,
   `Sec-Fetch-Site: same-origin` and `none` are accepted, `cross-site` and
   `same-site` are rejected, and a request with neither header is accepted
   because only a non-browser client omits both and it carries no ambient
   cookie. Reads are never origin-checked. Rejection is
   `403 REQUEST_ORIGIN_REJECTED`.
2. **Rate limits.** Token buckets meter chat turns, other writes, guest-session
   creation, and reads, each per verified guest and per socket peer. Rejection is
   `429 RATE_LIMITED` with an integer `Retry-After`. Only the socket peer address
   is used; forwarding headers are never read and `trustProxy` stays disabled.

Chat turns additionally pass through a bounded queue before the existing
per-session serializer runs. At most 4 turns call the model at once, at most 12
wait globally, and one session may hold one running plus one waiting turn. The
20-second wait deadline covers the whole wait, including waiting for an execution
slot, and is rechecked after a slot is granted, so an expired request never
reaches the agent. A full session queue is `429 RATE_LIMITED`; a full global
queue or an expired wait is `503 SERVER_BUSY`. Limits are code constants, not
configuration, and are reset by a restart.

---

## 13. Concurrency and atomicity

- Node.js runs JavaScript on one thread. Synchronous business-service methods
  cannot interleave.
- All in-memory business mutations are synchronous and complete before returning.
- `orderService.confirmOrder` validates the grant, updates order state, and
  clears the cart without `await`.
- The runner sets `toolCallConcurrency: 1` so multiple tool
  calls in one model turn do not race on cart state.
- Conversation persistence is asynchronous. Message appends run in a Prisma
  transaction that locks the session row and allocates sequences atomically.
  The partial unique index resolves concurrent active-session creation.
- The guest-enabled HTTP API serializes turns per guest session across requests
  with an in-process FIFO keyed by the resolved `sessionId`, inside a bounded
  admission queue with a global concurrency cap (ADR-050). Different sessions
  run independently up to the cap. The conversation route forwards customer
  text, including `yes`/`no`, through the shared runner; no cart, order, or
  confirmation logic is reimplemented in the adapter. Business state stays in one
  process, so the API must run as a single long-lived instance; serverless and
  horizontally scaled deployment are not allowed without a new decision.
- Do not rely on timing or `setTimeout` for correctness.

---

## 14. Configuration

Configuration is loaded once at startup and validated with Zod. The canonical
variable table lives in `README.md`; `.env.example` is the authoritative list.
Architecturally relevant points:

- Provider, database, port, tenant, cookie secret, web origin, test database,
  Telegram token, and log level are all validated at startup; a missing or
  invalid value fails fast without printing the supplied value.
- `RESTAURANT_ID` is trusted configuration. It selects the knowledge tenant for
  the agent tool and the API restaurant route and must never come from a request.
- `WEB_ORIGIN` is the exact browser origin allowed to issue state-changing API
  requests. It is required by the HTTP entry point and must have no credentials,
  path, query, or fragment; the stored value is the normalized origin.
- `API_BASE_URL` is server-only for the web app's `/api` proxy; the browser never
  receives a backend hostname.
- `TEST_DATABASE_URL` is tests only and its database name must end in `_test`.

The web app uses a server-only `API_BASE_URL` and a same-origin `/api` proxy
(ADR-046) rather than the earlier planned `NEXT_PUBLIC_API_BASE_URL`.

Rules:

- Do not read `process.env` directly outside `src/config/env.ts`,
  `src/db/client.ts`, `prisma7.config.ts`, and
  `apps/customer-web/lib/api/base-url.ts` plus `apps/customer-web/next.config.ts`.
- Do not print the API key or database URLs, even when validation fails.
- Do not hardcode a model name in source.
- Unit tests construct services directly and do not require provider credentials.
  Database integration tests require `TEST_DATABASE_URL` and fail fast without it.
- Do not add CORS configuration or environment knobs for rate limits or queue
  sizes; those values are approved code constants (ADR-050).

---

## 15. Extensibility

The MVP intentionally avoids infrastructure. Future extensions should fit the
existing boundaries:

| Future extension | Where it fits | Required change |
| --- | --- | --- |
| Persistent store | `SessionStore` interface + adapter | Async transaction/lock for order placement |
| Semantic knowledge retrieval (RAG) | `search_restaurant_knowledge` tool over the existing retrieval service | Implemented; further work is reranking, citations, and freshness filtering |
| Multiple restaurants | Restaurant ID in trusted session context, menu service, and knowledge services | Replace the process-wide `RESTAURANT_ID` with a per-customer binding; knowledge tables are already multi-tenant |
| Real inventory | Availability service + reservation service | Reservation semantics and expiry |
| Payment | New service behind a new approved tool | New security review |
| Web/mobile client | `src/http/` Fastify adapter plus `apps/customer-web` Next.js app over the same runner/services | Menu landing page, rich interactive chat with backend-authored presentation blocks, cart, and order views implemented (Milestones 2A–2C, Customer Experience 3A) with baseline response hardening (2D) and admission controls (1G); keep business rules out of the client |
| Streaming | Runner streaming API + CLI renderer | Preserve authoritative panels |
| Multi-agent | Agent orchestration layer | Do not let specialists bypass services |
| MCP integration | Tool adapter layer | Treat external data as untrusted |
| Evals | Test/eval harness with a live model | Keep CI deterministic; live evals opt-in |

Do not implement these without a new decision record and human approval.

---

## 16. Directory structure (current and planned)

```text
TableMate-agent/
  AGENTS.md
  README.md
  package.json
  apps/customer-web/           # Next.js menu, chat, cart, and order views (implemented)
    app/                       # layout, landing page, chat, cart, order details, loading, error, and 404
    components/                # header, hero, category nav, menu, states, rich chat presentation, cart, and order UI
    lib/api/                   # base URL, contract-validated client, loader
    lib/chat/                  # browser conversation adapter and chat view state
    lib/http/                  # shared same-origin browser JSON transport
    lib/cart/                  # cart browser adapter and cart view state
    lib/orders/                # order-read adapter, order status hook, status labels
    lib/format/                # integer money, opening-hours, and timestamp helpers
    lib/menu/                  # category grouping and labels
    lib/web-api-error.ts       # shared safe API error type
    tests/                     # jsdom component, chat, cart, order, client, boundary, proxy tests
  packages/contracts/          # shared HTTP envelope/DTO and presentation Zod schemas (implemented)
    src/{envelope,health,menu,messages,orders,restaurant,session,cart,presentation,index}.ts
    test/                      # strict-schema and boundary tests
  tsconfig.json
  tsconfig.build.json          # Phase 0
  vitest.config.ts             # Phase 0
  .env.example                 # Phase 0
  prisma/
    schema.prisma              # conversation + restaurant knowledge
    migrations/                # checked-in SQL
    seed.ts                    # seed runner (DATABASE_URL only)
    seed-data.ts               # two-restaurant demo data
  docs/
    PRD.md
    ARCHITECTURE.md
    AGENT_DESIGN.md
    IMPLEMENTATION_PLAN.md
    TECHNICAL_DECISIONS.md
    TESTING_STRATEGY.md
  evaluation/                    # isolated, not imported by src/
    domain.ts                    # dataset, metric, report schemas
    dataset.ts                   # load, hash, seed-grounding validation
    text.ts                      # deterministic matching helpers
    metrics.ts                   # retrieval scoring and summaries
    checks.ts                    # deterministic answer checks
    answer-metrics.ts            # answer summaries
    retrieval-evaluator.ts
    agent-evaluator.ts
    judge.ts                     # optional advisory LLM judge
    report.ts
    adapters.ts                  # recording retrieval and in-memory sessions
    run.ts                       # npm run eval:rag entry point
    data/rag-eval.v1.json        # versioned evaluation dataset
    reports/                     # generated, gitignored
  src/
    index.ts
    knowledge-ingest.ts         # management-plane ingestion CLI
    composition.ts
    http/                       # Fastify HTTP adapter (implemented)
      server.ts                 # routes, admission hooks, response headers, safe error mapping
      session-routes.ts         # guest session create/get/reset
      message-routes.ts         # conversation turn and projected history with optional blocks
      cart-routes.ts            # guest cart read/add/update/remove
      order-routes.ts           # guest pending and order-by-ID reads
      turn-serializer.ts        # per-session FIFO turn queue
      chat-queue.ts             # bounded chat admission: slots, queue, wait deadline
      origin-guard.ts           # strict Origin and Sec-Fetch-Site validation
      rate-limit-policy.ts      # named per-guest/per-peer budgets and peer normalization
      rate-limiter.ts           # in-process token bucket store
      guest-cookie.ts           # signed HttpOnly guest cookie codec
      envelope.ts
      errors.ts
      main.ts
    config/env.ts
    config/log-level.ts
    db/{client,errors}.ts
    repositories/{customer,conversation-session,restaurant,knowledge,knowledge-ingestion,knowledge-retrieval}.repository.ts
    repositories/pgvector.ts    # validated vector literal serializer
    domain/{types,errors,knowledge,ingestion,retrieval,web-guest,presentation,order-projection}.ts
    data/menu.ts
    services/{menu,cart,order,order-approval,customer-session,conversation-history,presentation,restaurant,knowledge,knowledge-validation,chunking,embedding,knowledge-ingestion,knowledge-retrieval}.service.ts
    services/order-approval-workflow.ts
    embeddings/gemini-embedding.ts
    session/conversation-session-store.ts
    agent/{waiter-agent,instructions,runner,presentation-trace}.ts
    agent/tools/{menu,cart,order,knowledge,presentation,result,index}.ts
    telegram/{session-registry,message-handler,bot,main}.ts
    cli/{repl,render}.ts
    logging/logger.ts
  tests/
    unit/{agent,config,data,domain,logging,services,session,telegram}/
    unit/contracts/              contract/domain drift tests
    unit/http/                   HTTP adapter boundary, cookie, serializer, and DTO tests
    integration/{agent,cli,mvp,telegram,db,http}/
    cli/
    evaluation/                  # deterministic evaluation tests
```

Implemented terminal modules are `src/cli/repl.ts` and `src/cli/render.ts`.
The REPL receives its runner, cart service, session ID, input/output streams, and
optional interrupt signal as dependencies. It handles commands and presentation;
the runner owns model interaction and the approval state machine. `src/index.ts`
creates a single session and wires these modules to the Gemini-backed agent
through `src/composition.ts`.

Implemented Telegram modules are `src/telegram/session-registry.ts`,
`src/telegram/message-handler.ts`, `src/telegram/bot.ts`, and
`src/telegram/main.ts`. The handler owns commands and per-user serialization; the
bot adapter only translates grammY updates and chunked replies. `main.ts`
requires `TELEGRAM_BOT_TOKEN`, builds the same shared application, and starts
long polling. The returned grammY `Bot` can later be driven by a webhook through
`bot.handleUpdate(update)` without changing business code.

---

## 17. Verification notes

The following capabilities were verified in installed `ai@7.0.179` and
`@ai-sdk/google@4.0.124` declarations and exercised by tests:

- `ToolLoopAgent` accepts a language model, instructions, keyed tool set,
  `stopWhen`, and `toolCallConcurrency`.
- `tool()` accepts Zod `inputSchema`, `execute`, and strict mode; tool names
  come from keys in the registered tool set.
- Agent `generate()` accepts `ModelMessage[]`, returns tool calls/results, and
  exposes generated `responseMessages` for persisted conversation history.
- `MockLanguageModelV4` from `ai/test` supports deterministic provider-free
  agent behavior tests.
- The Google provider accepts a model identifier and explicit API key through
  `createGoogleGenerativeAI`.
- grammY `Bot` accepts a token and optional `botInfo`; `handleUpdate(update)`
  processes one update without polling, `Api.config.use` installs a transformer
  for test doubles, and `GrammyError` exposes `method` and `error_code` without
  requiring message text in logs.
- Prisma `7.10.1` accepts the composite `(restaurantId, categoryId)` relation and
  emits the composite foreign key in `prisma migrate diff`; PostgreSQL rejects a
  document that references another restaurant's category.
- Prisma `7.10.1` accepts `Unsupported("vector(1536)")`, omits that field from
  generated query models, and permits the raw parameterized `::vector` casts used
  by the ingestion repository.
- The installed AI SDK `embedMany` accepts `values`, `dimensions`,
  `maxRetries`, `maxParallelCalls`, `abortSignal`, and `providerOptions`; the
  Google adapter maps `dimensions` to `outputDimensionality` and forwards
  `providerOptions.google.taskType`.
- `MockEmbeddingModelV4` from `ai/test` supports deterministic, provider-free
  embedding tests in both unit and database integration suites.
- pgvector `0.8.1` is installable on the application and test databases, accepts
  `vector(1536)` with HNSW cosine indexing, and rejects vectors of the wrong
  dimension. Retrieval uses the `<=>` cosine operator with a bound `::vector`
  parameter, `1 - distance` similarity, and a bound `LIMIT`.
- The installed `@ai-sdk/google` types accept `RETRIEVAL_QUERY` alongside
  `RETRIEVAL_DOCUMENT`, and the adapter forwards `providerOptions.google.taskType`
  for both document and query embeddings.
- `generateObject` in `ai@7.0.179` accepts a language model, strict record schema,
  system prompt, temperature, retry limit, and prompt; it returns a parsed
  `object`. It emits a deprecation warning in favor of `generateText` output but
  remains functional. Evaluation tests use `MockLanguageModelV4`; no live judge
  call is required.
- Vitest `5.1.1` runs on Node `v22.23.1` with TypeScript `7.0.2`.
- Fastify `5.12.9` is installed for the HTTP API. Next.js `16.5.1`, React
  `19.3.1`, and Tailwind CSS `4.3.5` are installed for `apps/customer-web`; the
  production build succeeds without a running backend because the landing page is
  dynamic and fetched at request time. jsdom `31.3.0` and Testing Library run the
  web component tests without a browser (ADR-035, ADR-038, ADR-046).

The application-owned order approval workflow is verified by deterministic
service and runner integration tests. No provider-specific approval API is
required.
