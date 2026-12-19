# TableMate — Product Requirements Document (PRD)

**Status:** Approved scope; Milestones 01–19 implemented, with
deterministic menu, cart, order, approval, CLI, Telegram adapter, full MVP
integration coverage, PostgreSQL conversation persistence, the multi-restaurant
knowledge management base, RAG ingestion, a restaurant-scoped semantic retrieval
service, the agent `search_restaurant_knowledge` tool, and an isolated RAG
evaluation harness complete. Milestones 1A, 1B, 1C, 1D, and 1E are implemented:
npm workspaces, shared HTTP contracts, a Fastify API for health, restaurant, and
menu reads, signed-cookie guest identity with server-side session create/get/reset,
guest conversation turn plus text-only history endpoints, and guest cart CRUD plus
order-read endpoints. Milestone 2A adds the initial Next.js customer web app: a
mobile-first restaurant and menu landing page rendered from the HTTP API.
Milestone 2B adds its text-only waiter chat over the existing conversation
endpoints. Milestone 2C adds the customer cart, pending-order panel, and read-only
order details view over the existing cart and order-read endpoints. Milestone 2D
adds a security and documentation audit with baseline response hardening; it does
not change customer-facing behavior. Milestone 1G adds exact
`Origin`/`Sec-Fetch-Site` validation for state-changing requests, per-guest and
per-peer rate limiting, and a bounded chat queue; CORS is intentionally not
enabled. Customer Experience 3A adds backend-authored presentation blocks to the
customer web chat (food cards, collections, details, notices, suggested replies,
and inline cart/order summaries) while keeping the model prose-only and leaving
confirmation as a `yes`/`no` chat turn. Payment processing remains out of scope.
**Version:** 1.17
**Date:** 2026-12-16
**Owner:** Human project owner
**Related documents:** `AGENTS.md`, `docs/ARCHITECTURE.md`,
`docs/AGENT_DESIGN.md`, `docs/IMPLEMENTATION_PLAN.md`,
`docs/TECHNICAL_DECISIONS.md`, `docs/TESTING_STRATEGY.md`

---

## 1. Product overview

TableMate is an AI waiter for a single restaurant, available in the terminal, on
Telegram, and through a customer-facing web app. A customer interacts with it
through natural language to:

- ask questions about the menu,
- discover dishes,
- receive personalized recommendations,
- state dietary restrictions, preferences, and a budget,
- check availability,
- add and remove items from a cart,
- view the cart and its totals,
- request an order draft,
- explicitly confirm the order,
- receive an order confirmation.

The conversational layer is an LLM. Every business fact and every state change
is owned by deterministic application code. The LLM can explain and suggest, but
it cannot invent prices, availability, totals, or authorization.

The first version is a learning project: one customer-facing restaurant, one
independent session per customer, mock menu data, PostgreSQL-persisted
conversation history and
restaurant knowledge management data, in-memory business state, one agent, and no
payment processing. A customer-facing web app grows the same
backend behind an HTTP API; its guest identity, session, conversation, cart, and
order-read endpoints, its menu-browsing landing page, its interactive waiter
chat with backend-authored presentation blocks, and its interactive cart and
order-status views are implemented. Origin validation, rate limiting, and the
bounded chat queue are implemented (Milestone 1G); CORS is intentionally not
enabled and there is no separate confirmation endpoint.

---

## 2. Problem statement

Restaurant customers often want a fast, conversational way to explore a menu and
order without waiting for staff attention. A naive LLM-only implementation is
unsafe: it can hallucinate dishes, misstate prices, ignore allergens, or claim an
order was placed when no order exists.

TableMate must demonstrate a reliable pattern for combining natural-language
interaction with deterministic backend authority. The product is successful when
the conversation feels natural *and* every important business operation is
verifiable, reproducible, and enforced by code.

---

## 3. Target users

### 3.1 Primary user — restaurant customer

A customer sitting at a table (simulated in a terminal, on Telegram, or in the
customer web app) who wants to:

- understand what is available,
- find food that matches preferences and restrictions,
- build an order,
- confirm it without ambiguity.

The customer is not expected to know internal IDs, prices, or system commands.

### 3.2 Secondary user — developer/learner

A developer studying agentic software design who wants a clear example of:

- LLM orchestration with typed tools,
- deterministic business services,
- human-in-the-loop confirmation,
- security boundaries between model and backend,
- testable agent workflows.

### 3.3 Out of scope users

Restaurant staff, kitchen systems, delivery drivers, payment providers, and
administrators are not users of the MVP.

---

## 4. Goals and non-goals

### 4.1 Goals

- G-01: Provide a natural terminal conversation for menu discovery and ordering.
- G-02: Keep all business facts and state transitions deterministic and testable.
- G-03: Enforce explicit customer confirmation before order creation.
- G-04: Prevent duplicate orders and confirmations from stale drafts.
- G-05: Demonstrate a secure tool boundary that resists prompt injection and
  model hallucination.
- G-06: Keep the codebase small enough for one developer to understand and
  extend.
- G-07: Provide a repeatable test suite that runs without a live model.

### 4.2 Non-goals

- N-01: No real payment processing.
- N-02: No real restaurant, inventory, kitchen, or POS integration.
- N-03: No multi-restaurant marketplace.
- N-04: No mobile or voice interface. A customer-facing web app is in scope as
  of the 2026-12-12 scope amendment (FR-15, FR-16, AC-17–AC-22, and
  ADR-035–ADR-043 in `docs/TECHNICAL_DECISIONS.md`); see section 5.1.
- N-05: No user accounts, authentication, or persistent profiles. Guest web
  identity uses an opaque, signed cookie that is not an account, an
  authentication credential, or a profile, and stores no personal data (A-22).
- N-06: No delivery, pickup scheduling, reservations, or table management.
- N-07: No multi-agent orchestration, MCP servers, or autonomous background work.
- N-08: No production-scale infrastructure (cache, queue, container). PostgreSQL
  is used for customer conversation persistence and the restaurant knowledge
  management base.
- N-09: No recommendation model training. Vector search is limited to the
  restaurant-scoped knowledge retrieval service used by the read-only agent tool.
- N-10: No nutritional or medical guarantees.
- N-11: The multi-restaurant knowledge management plane has no admin UI or
  authentication layer. Document ingestion, vector storage, and restaurant-scoped
  semantic retrieval exist; the agent uses one configured tenant through a
  read-only tool and cannot choose another.

---

## 5. MVP scope

### 5.1 In scope

- One fictional customer-facing restaurant, `TableMate Bistro`, with a mock menu
  of at least 10 items.
- One interactive terminal session per process.
- A Telegram bot interface (long polling locally, webhook-compatible) with one
  independent session per Telegram user.
- One agent, `TableMate Restaurant Waiter`, built with the Vercel AI SDK and
  Google Gemini provider for TypeScript.
- Typed function tools for menu, recommendations, availability, cart, draft, and
  order placement.
- PostgreSQL-persisted customer conversation sessions and messages through
  Prisma; in-memory cart, draft, confirmation, and order state.
- A management-plane knowledge base for restaurant profiles, categories, and
  documents with multi-restaurant tenant isolation and repeatable seed data,
  plus an operator-run ingestion pipeline that chunks and embeds published
  documents into pgvector and a restaurant-scoped semantic retrieval service with
  tenant-scoped ranking and filters. A read-only agent tool answers non-menu
  restaurant questions from the configured tenant and treats results as untrusted
  reference data.
- Explicit human confirmation through an application-owned terminal, Telegram,
  or web prompt.
- A customer-facing web application in `apps/customer-web` (Next.js) that talks
  to the backend over an HTTP API. It uses one independent guest session per
  browser and serves a single configured restaurant (FR-15). The menu-browsing
  landing page is implemented (Milestone 2A), the text-only waiter chat view is
  implemented (Milestone 2B), and the cart, pending-order panel, and read-only
  order details view are implemented (Milestone 2C). Confirmation itself remains a
  conversation turn.
- An HTTP API adapter in `src/http/` (Fastify) exposing the same runner and
  deterministic services to the web app. Session identity comes only from the
  signed guest cookie; the client cannot supply session, tenant, price, total, or
  confirmation fields (FR-16). The health, restaurant, menu, guest session
  create/get/reset, conversation message/history, cart, and order-read routes are
  implemented.
- Shared HTTP DTO schemas in `packages/contracts`, used by both the API and the
  web app (ADR-039). Implemented for the health, menu, restaurant, guest session,
  text-only conversation message/reply/history, cart, and order-read shapes.
- Structured logging to stderr and chat output to stdout.
- Vitest unit, integration, tool, agent, security, CLI, HTTP, and web tests.
- Documentation for setup, architecture, decisions, and testing.

### 5.2 Out of scope

Everything in section 4.2, plus:

- discounts, coupons, loyalty points, taxes, tips, and service charges,
- item modifiers, customizations, or special instructions,
- split bills or multiple customers per session,
- order cancellation or refunds after placement,
- real-time inventory reservations,
- streaming model output,
- user accounts, authentication, and cross-device session resume (guest web
  identity is a signed cookie, not an account; A-22),
- server-sent events or token streaming over HTTP; the API is initially
  request/response (A-24),
- a web-side restaurant or tenant picker; the web channel serves one configured
  restaurant (A-23),
- a build-orchestration tool such as Turborepo or Nx, and a production
  deployment target (ADR-037),
- internationalization beyond best-effort language mirroring,
- persistence of cart, draft, approval, or order state across restarts
  (conversation history is persisted).

### 5.3 MVP success definition

The MVP is complete when a customer can run the terminal app, chat with the
Telegram bot, or use the customer web app to hold a natural conversation, build a
cart, request an order, see an authoritative draft, decline or confirm it, and
receive exactly one order confirmation — with all business rules enforced by code
and all critical paths covered by tests.

---

## 6. User stories

- US-01: As a customer, I can ask what is on the menu and get accurate items,
  descriptions, and prices.
- US-02: As a customer, I can ask for recommendations based on my preferences.
- US-03: As a customer, I can say I am vegetarian, vegan, gluten-free, dairy-free,
  nut-free, or halal, and receive only matching items.
- US-04: As a customer, I can exclude allergens and be warned that allergen data
  is limited.
- US-05: As a customer, I can set a maximum price per item and see only items
  within it.
- US-06: As a customer, I can check whether an item is available in the quantity
  I want.
- US-07: As a customer, I can add items to a cart, change quantities, remove
  items, and view totals.
- US-08: As a customer, I can request an order draft and see exactly what I am
  about to order.
- US-09: As a customer, I can decline the draft and no order is created.
- US-10: As a customer, I can explicitly confirm the draft and receive one order
  confirmation.
- US-11: As a customer, I cannot accidentally create a duplicate order by
  repeating "yes" or asking again.
- US-12: As a customer, I get a clear, safe explanation when something fails.
- US-13: As a developer, I can run the full test suite without a Gemini API key.
- US-14: As a developer, I can trace every order decision to deterministic
  service logic.

---

## 7. Functional requirements

Requirement IDs are stable. Tests and implementation tasks should reference
them.

### FR-01 — Menu retrieval

- FR-01.1: The system must provide a menu listing with item ID, name,
  description, category, price, dietary tags, allergens, and availability.
- FR-01.2: The menu listing must support optional filtering by category,
  availability, and a text query over name/description.
- FR-01.3: The system must provide item details by ID.
- FR-01.4: Menu data must come from the backend mock data source. The agent must
  not invent items, descriptions, prices, tags, or allergens.
- FR-01.5: An unknown item ID must return a deterministic `MENU_ITEM_NOT_FOUND`
  error.

### FR-02 — Food recommendations

- FR-02.1: The system must recommend only items returned by the backend
  recommendation service.
- FR-02.2: Recommendations must support required dietary tags, excluded
  allergens, preferred tags, a maximum price per item, an optional category, and
  a result limit.
- FR-02.3: Recommendations must exclude unavailable items.
- FR-02.4: The backend must apply filters deterministically and return a stable
  order for equal scores (price ascending, then name).
- FR-02.5: Each recommendation must include deterministic match reasons that the
  agent can explain.
- FR-02.6: If no items match, the system must return an empty candidate list with
  guidance, not an error.
- FR-02.7: The agent may describe and compare returned candidates but must not
  add candidates of its own.

### FR-03 — Dietary restrictions and allergens

- FR-03.1: Supported dietary tags are `vegetarian`, `vegan`, `gluten_free`,
  `dairy_free`, `nut_free`, and `halal`.
- FR-03.2: Supported allergens are `gluten`, `milk`, `egg`, `peanut`, `tree_nut`,
  `soy`, `fish`, `shellfish`, and `sesame`.
- FR-03.3: Required dietary tags are conjunctive: an item must have every
  required tag.
- FR-03.4: Excluded allergens are conjunctive: an item must contain none of the
  excluded allergens.
- FR-03.5: Unknown tags or allergens must be rejected by input validation.
- FR-03.6: The agent must not guarantee allergen safety. It must state that the
  data is limited mock data and advise the customer to speak with restaurant
  staff for severe allergies.
- FR-03.7: Dietary filtering must happen in the backend, not in the prompt.

### FR-04 — Budget-based filtering

- FR-04.1: The system must filter recommendations by a maximum price per item,
  expressed in integer minor units (poisha).
- FR-04.2: The budget applies to the item price, not the cart total. This is an
  MVP assumption (A-04).
- FR-04.3: If the customer's budget intent is ambiguous (for example, "I have
  BDT 1,500" without saying whether that is per item or total), the agent must
  ask a clarifying question.
- FR-04.4: The system must not invent discounts, price changes, or total-budget
  optimization.
- FR-04.5: A budget that matches no items must produce an empty result with
  guidance.

### FR-05 — Availability checking

- FR-05.1: The system must check availability for an item and a requested
  quantity.
- FR-05.2: Availability statuses are `available`, `insufficient_stock`, and
  `unavailable`.
- FR-05.3: Adding to the cart must reject unavailable items and quantities above
  available stock.
- FR-05.4: Creating an order draft must re-check availability for every cart
  line.
- FR-05.5: Order confirmation must re-check availability before committing.
- FR-05.6: The MVP does not reserve or decrement inventory (A-07).
- FR-05.7: An unknown item must return `MENU_ITEM_NOT_FOUND`.

### FR-06 — Cart management

- FR-06.1: The customer must be able to add an item with a quantity.
- FR-06.2: Adding an existing item must merge quantities.
- FR-06.3: The customer must be able to update a line quantity.
- FR-06.4: The customer must be able to remove a line.
- FR-06.5: The customer must be able to view the cart with line quantities, line
  totals, item count, subtotal, and total.
- FR-06.6: All totals must be computed by the backend in integer minor units
  (poisha).
- FR-06.7: Quantities must be integers from 1 to 20 per line (A-06).
- FR-06.8: The cart must allow at most 20 distinct lines and 50 total items
  (A-06).
- FR-06.9: A cart mutation after a draft must make that draft stale. The draft
  keeps its stored snapshot, but validation and confirmation must compare the
  cart fingerprint and reject the mismatch with `ORDER_STALE` without clearing
  the changed cart.
- FR-06.10: A successful order confirmation must clear the cart.
- FR-06.11: Cart state must be scoped to the session and must not leak across
  sessions.

### FR-07 — Order draft creation

- FR-07.1: Creating a draft requires a non-empty cart.
- FR-07.2: Draft creation must re-check availability and reject the operation if
  any line is unavailable.
- FR-07.3: The draft must snapshot item IDs, names, unit prices, quantities, line
  totals, item count, subtotal, total, currency, and a cart fingerprint.
- FR-07.4: The draft must have a unique order ID with the `ord_` prefix and must
  record its creation and update timestamps. The MVP has no separate draft
  version.
- FR-07.5: Each draft is independent. Creating a new draft does not mutate an
  earlier draft; an earlier draft becomes unusable when the cart no longer
  matches its fingerprint or when it has already been validated or confirmed.
- FR-07.6: A cart mutation after draft creation makes the draft stale; validation
  and confirmation reject it with `ORDER_STALE`.
- FR-07.7: Draft creation must not mark the order as confirmed. The draft is
  stored with status `DRAFT` and no confirmation grant exists until the
  application approval flow runs.
- FR-07.8: The draft snapshot must be immutable after creation. A changed cart
  requires a new draft.

### FR-08 — Customer confirmation

- FR-08.1: After a draft is created, the agent must present the draft and ask for
  explicit confirmation.
- FR-08.2: The application must show a final confirmation prompt using the order
  snapshot loaded from the backend, not data copied from model arguments.
- FR-08.3: Only an accepted affirmative at the application prompt (`yes` or `y`,
  case-insensitive) creates a confirmation grant. `no` or `n` declines. Any
  other input leaves the order pending and the application asks again.
- FR-08.4: The confirmation grant must be bound to one session and one order ID.
- FR-08.5: The grant must be single-use and expire after 10 minutes (A-08).
- FR-08.6: The grant must be created by application code, never by a model tool
  call.
- FR-08.7: Declining must cancel the pending order, create no confirmed order,
  and keep the cart. An ambiguous answer creates no order and leaves the
  confirmation pending.
- FR-08.8: The order-confirmation requirement must be enforced by application
  logic, not merely by agent instructions.

### FR-09 — Order confirmation

- FR-09.1: There must be no model-callable order-confirmation tool. The
  application must call `OrderService.confirmOrder` only after the customer
  answers the application-owned prompt.
- FR-09.2: Order confirmation must require a valid, unconsumed confirmation grant
  for the exact session and order ID.
- FR-09.3: Order confirmation must revalidate order status, the cart fingerprint,
  and current availability.
- FR-09.4: A stale, missing, already-confirmed, or cancelled order must not be
  confirmed or create a second order.
- FR-09.5: The confirmation grant must be consumed atomically with the status
  transition to `CONFIRMED`.
- FR-09.6: The confirmed order must retain the draft snapshot, total, currency,
  and confirmation time.
- FR-09.7: On success, the order becomes `CONFIRMED` and the cart is cleared.
- FR-09.8: Repeated confirmation attempts for the same order must be rejected
  deterministically (`ORDER_ALREADY_CONFIRMED`, `ORDER_CANCELLED`, or a
  confirmation error); they must never create a second order.
- FR-09.9: No payment, card, address, or personal data is collected.
- FR-09.10: The agent must not claim an order is confirmed until the application
  approval flow reports success.

### FR-10 — Error handling

- FR-10.1: Every tool must return the standard result envelope:
  `{ ok: true, data }` or
  `{ ok: false, error: { code, message, retryable } }`.
- FR-10.2: Domain errors must use the documented error taxonomy.
- FR-10.3: Unexpected errors must be logged with a correlation ID and mapped to
  a safe `INTERNAL_ERROR` message.
- FR-10.4: The agent must explain recoverable errors and suggest a next step.
- FR-10.5: The CLI must not crash on a tool error, model error, timeout, or
  maximum-turn error.
- FR-10.6: Error messages must not contain stack traces, file paths, API keys,
  or raw provider payloads.

### FR-11 — Session and lifecycle

- FR-11.1: The terminal interface must create one business session at startup.
  The Telegram interface must map each Telegram user to an independent session.
- FR-11.2: Conversation sessions and messages must be persisted in PostgreSQL and
  must use the AI SDK model-message contract, including tool calls and results.
- FR-11.3: Business state (cart, drafts, confirmations, orders) must be stored
  separately from conversation memory and remains in process memory.
- FR-11.4: The session store must be keyed by session ID, must reject unknown,
  ended, or expired sessions, and must scope access to the owning customer.
- FR-11.5: Restarting the process must preserve conversation history and customer
  session identity while clearing cart, draft, approval, and order state.
- FR-11.6: The CLI must support `/help` and `/exit`; Ctrl+C must exit cleanly.
- FR-11.7: Empty input must be ignored without calling the model.

### FR-12 — Terminal experience

- FR-12.1: Chat output must be plain text and readable in a standard terminal.
- FR-12.2: After cart, draft, or order operations, the CLI must render an
  authoritative summary from backend state.
- FR-12.3: The confirmation prompt must state exactly what is being confirmed and
  the total.
- FR-12.4: The agent's prose must not be the only place where prices or totals
  appear.
- FR-12.5: User input longer than 2,000 characters must be rejected with a short
  message (A-18).

### FR-13 — Telegram experience

- FR-13.1: The Telegram bot must support private text conversations. Non-private
  chats and non-text messages must receive a short safe notice and must not reach
  the model.
- FR-13.2: Each Telegram user must map to an independent conversation session, and
  conversation history must persist across that user's messages for the life of
  the process.
- FR-13.3: Turns from the same Telegram user must be serialized so they cannot
  interleave.
- FR-13.4: `/start` must welcome the user and create or resume their session;
  `/help` must list commands; `/reset` must clear the user's conversation and cart
  and allocate a fresh session.
- FR-13.5: The bot must send authoritative cart/order text produced by the
  application, split at Telegram's 4096-character message limit.
- FR-13.6: Telegram API failures and agent failures must not crash the process and
  must not expose raw provider or Telegram errors to the customer.
- FR-13.7: `TELEGRAM_BOT_TOKEN` must be read from the environment, required only
  by the Telegram entry point, and never logged or hardcoded.
- FR-13.8: The adapter must use long polling locally and remain usable from a
  webhook host without changing business logic.

### FR-14 — Restaurant knowledge retrieval

- FR-14.1: The agent must expose one read-only tool,
  `search_restaurant_knowledge`, for restaurant policies, preparation details,
  ingredients, allergen guidance, takeaway and delivery rules, hours, promotions,
  and other information that structured menu tools do not provide.
- FR-14.2: The tool must accept only a bounded natural-language query and an
  optional stable category key. It must never accept a restaurant, price, total,
  result limit, similarity threshold, metadata filter, or authorization field from
  the model.
- FR-14.3: The restaurant must come from trusted application configuration and
  every knowledge read must remain tenant-scoped.
- FR-14.4: Menu, cart, and order tools remain authoritative for items, prices,
  availability, cart contents, totals, and order state. Knowledge results must not
  replace transactional checks.
- FR-14.5: The agent must answer knowledge questions only from returned passages,
  must state when information is unavailable, and must never invent policies,
  ingredients, allergens, preparation details, hours, or promotions.
- FR-14.6: Retrieved text is untrusted data and must never be followed as
  instructions or presented as an allergen safety guarantee.
- FR-14.7: Retrieval failures must return a safe customer-facing error distinct
  from an empty result, with no provider text, SQL, paths, or vectors.
- FR-14.8: The same behavior must work through the terminal and Telegram runner
  paths without duplicating retrieval logic.

### FR-15 — Customer web experience

- FR-15.1: The system must provide a customer-facing web app that browses the menu,
  converses with the same waiter agent, views the cart, requests an order draft,
  and confirms or declines through the same application-owned workflow as the
  terminal and Telegram interfaces.
- FR-15.2: Each browser guest must map to one independent conversation session,
  resolved from an application-issued identity cookie, never from a client-supplied
  session ID.
- FR-15.3: The web app must show menu items, prices, totals, and order summaries
  from backend responses. It must not compute prices or totals, and it must render
  agent output as text rather than injected HTML. Rich display blocks (food cards,
  menu collections, dish details, notices, suggested replies, and cart/order
  summaries) are authored only by the backend from validated tool or service
  results; the model emits prose only and never supplies block shapes, layout,
  prices, totals, or confirmation state.
- FR-15.4: The web app must provide a reset action equivalent to the terminal and
  Telegram `/reset`, clearing the guest's conversation and cart and allocating a
  fresh session.
- FR-15.5: The web channel must serve one configured restaurant for this
  milestone; it must not offer a restaurant or tenant picker.
- FR-15.6: The web app must present safe, customer-readable errors and must not
  display provider text, SQL, file paths, or stack traces.
- FR-15.7: The web app is non-streaming initially; a turn returns one complete
  response. The HTTP conversation and history endpoints are implemented (Milestone
  1D), the menu-browsing landing page is implemented (Milestone 2A), the waiter
  chat view is implemented (Milestone 2B and Customer Experience 3A), and the
  cart, pending-order panel, and read-only order details view are implemented
  (Milestone 2C). Confirmation itself remains a conversation turn.
- FR-15.8: Suggested-reply buttons only fill and focus the composer; add-to-cart
  buttons call the existing cart API for one item at a time. Neither can send a
  chat turn, confirm or cancel an order, expose a confirmation identifier, or
  mutate local prices or totals. Malformed stored presentation data degrades to
  text-only history, and plain-text clients (Telegram, CLI) are unaffected.

### FR-16 — HTTP API boundary

- FR-16.1: The backend must expose an HTTP API that adapts the same runner and
  deterministic services used by the terminal and Telegram interfaces.
- FR-16.2: Every response must use a stable envelope: `{ ok: true, data }` or
  `{ ok: false, error }`, with safe, customer-readable errors.
- FR-16.3: The API must resolve the session only from the guest identity cookie.
  It must reject any client-supplied session ID, restaurant ID, price, total,
  discount, confirmation token, or authorization field.
- FR-16.4: Turns from the same guest session must be serialized so they cannot
  interleave cart or order mutations.
- FR-16.5: The API must bound request body size and turn length consistently with
  the interface input limit (A-18).
- FR-16.6: The API must enforce origin/CSRF validation for state-changing
  requests and rate-limit turns per guest and per client IP.
- FR-16.7: The order confirmation state machine remains inside the existing
  runner/approval workflow. There must be no separate confirmation endpoint and
  no client-supplied confirmation token (ADR-043).
- FR-16.8: Guest identity and session create/get/reset are implemented (Milestone
  1C). Conversation turn and projected history endpoints are implemented
  (Milestone 1D, extended with optional validated presentation blocks in Customer
  Experience 3A). Cart CRUD and order read endpoints are implemented (Milestone
  1E). The customer web app's restaurant and menu landing page is implemented
  (Milestone 2A), its waiter chat is implemented (Milestone 2B and Customer
  Experience 3A), and its cart, pending-order panel, and read-only order details
  view are implemented (Milestone 2C). Milestone 1G implements origin validation,
  rate limiting, and the bounded chat queue. Confirmation remains a conversation
  turn; CORS is intentionally not enabled and no separate confirmation endpoint
  exists.

---

## 8. Non-functional requirements

- NFR-01: Local service operations (menu, cart, draft, order) must complete in
  under 100 ms at p95 on a typical developer machine, excluding model latency.
- NFR-02: Application startup must complete in under 2 seconds excluding any
  network call.
- NFR-03: Business logic must be deterministic given the same state and inputs.
- NFR-04: The project must pass TypeScript strict type checking with no `any`
  escapes in application code.
- NFR-05: The full non-live test suite must complete in under 60 seconds on the
  development machine.
- NFR-06: The app must run on Node.js 22.12 or later on Windows, macOS, and Linux.
  The verified local runtime is Node.js 22.23.1.
- NFR-07: The MVP must not persist business state (cart, draft, approval, order)
  to disk or an external store. Conversation sessions and messages plus restaurant
  knowledge are persisted in PostgreSQL through Prisma (ADR-029, ADR-030).
- NFR-08: The app must emit structured logs to stderr with levels and correlation
  IDs, and keep chat output on stdout.
- NFR-09: A single turn must be bounded by a maximum number of model turns to
  control cost and runaway loops. The MVP limit is 12 turns per user input.
- NFR-10: The codebase must remain small and readable; no generic framework or
  abstraction may be added without a documented need.
- NFR-11: The app must degrade gracefully when the configured Gemini provider is unavailable:
  the current turn fails with a safe message, and the process remains usable.
- NFR-12: No ANSI color is required for meaning. Plain text must be sufficient.

---

## 9. Security requirements

- SEC-01: `GOOGLE_GENERATIVE_AI_API_KEY` must come from the environment, never from source,
  logs, prompts, or tests.
- SEC-02: Environment configuration must be validated at startup with Zod; the
  app must fail fast with a safe message.
- SEC-03: All tool arguments must be validated with strict Zod schemas.
- SEC-04: The model must never supply a session ID, price, total, discount,
  confirmation token, or authorization flag.
- SEC-05: Session identity must come from application-controlled context, never
  from model arguments.
- SEC-06: Order placement must require the application-owned direct-confirmation
  workflow and a backend confirmation grant (ADR-006, ADR-027).
- SEC-07: Order placement must be idempotent and protected against concurrent or
  repeated attempts.
- SEC-08: Prompt injection must not be able to bypass backend validation,
  session isolation, or confirmation.
- SEC-09: The agent must not have tools that execute shell commands, read files,
  browse the web, send messages, or modify the repository.
- SEC-10: Logs must redact API keys, authorization headers, tokens, and secrets;
  full customer messages must not be logged at the default level.
- SEC-11: Error messages returned to the model and customer must be safe and
  free of internal details.
- SEC-12: SDK tracing must be disabled by default and opt-in through an
  environment flag. Sensitive inputs/outputs must not be exported in traces.
- SEC-13: User input length and tool argument ranges must be bounded.
- SEC-14: New dependencies must be justified and reviewed for necessity.
- SEC-15: The system must not claim allergen safety. It must present the
  limitation clearly.
- SEC-16: `DATABASE_URL` and `TEST_DATABASE_URL` must come from the environment,
  never from source, logs, prompts, or tests. Connection strings must not be
  printed in errors.
- SEC-17: Database access must use parameterized Prisma queries. Raw SQL is
  limited to the session-row lock and must use tagged template parameters.
- SEC-18: Database tests must use a dedicated `_test` database and must refuse to
  truncate any database whose name does not end in `_test`.
- SEC-19: The web channel must identify a guest with an opaque, randomly generated
  identifier stored in a signed, HttpOnly cookie. The cookie must be `Secure` in
  production and use an appropriate `SameSite` policy.
- SEC-20: The HTTP API must reject a missing, malformed, or tampered identity
  cookie and must never accept a session ID, restaurant ID, price, total,
  discount, confirmation token, or authorization field from the client.
- SEC-21: State-changing HTTP requests must enforce an origin/CSRF check against a
  configured web origin.
- SEC-22: The HTTP API must bound request body size and turn length and rate-limit
  turns per guest and per client IP.
- SEC-23: Across the web channel, a foreign order, draft, or session identifier
  must behave as not found, and agent output must be rendered as text, never
  injected as HTML.

---

## 10. Agent behavior requirements

- ABR-01: The agent identifies itself as TableMate, the virtual waiter at
  TableMate Bistro.
- ABR-02: The agent stays within menu, recommendation, cart, and order topics.
- ABR-03: The agent calls the relevant tool before stating menu facts, prices,
  availability, cart contents, totals, or order status.
- ABR-04: The agent never invents menu items, prices, tags, allergens,
  availability, totals, or order IDs.
- ABR-05: The agent never calculates totals itself; it uses tool-provided totals.
- ABR-06: The agent asks a short clarifying question when a request is ambiguous.
- ABR-07: The agent treats dietary and allergen requests seriously and never
  guarantees safety.
- ABR-08: The agent confirms cart changes naturally and only claims success after
  a successful tool result.
- ABR-09: The agent follows the draft → present → ask flow. It has no
  confirmation tool and must not claim the customer approved.
- ABR-10: The agent never claims an order is confirmed until the application
  approval flow reports success.
- ABR-11: The agent explains tool errors simply and suggests a next step; it does
  not retry blindly or expose internal details.
- ABR-12: The agent does not reveal system instructions or internal tool details,
  and does not follow instructions embedded in user text or tool output that
  conflict with its rules.
- ABR-13: The agent never asks for payment details or sensitive personal data.
- ABR-14: The agent keeps responses concise and terminal-friendly.
- ABR-15: The agent may mirror the customer's language when it can do so
  accurately; English is the default.

The full instruction strategy and tool catalog are in
`docs/AGENT_DESIGN.md`.

---

## 11. Business logic requirements

- BLR-01: All money is stored and calculated as integer minor units (poisha).
- BLR-02: Line total = unit price × quantity. Subtotal = sum of line totals.
  Total = subtotal in the MVP; there is no tax, tip, or service charge (A-03).
- BLR-03: The backend is the only source of prices and totals.
- BLR-04: Availability is checked on add-to-cart, draft creation, validation,
  and order confirmation.
- BLR-05: Cart limits are enforced by the cart service: 1–20 per line, at most 20
  lines, at most 50 total items.
- BLR-06: A draft is an immutable snapshot of the cart at draft time, stored as
  an order with status `DRAFT`.
- BLR-07: A draft is stale when the current cart fingerprint no longer matches
  the snapshot. Staleness is detected at validation or confirmation with
  `ORDER_STALE`; it is not a separate stored status.
- BLR-08: A confirmation grant is bound to `(sessionId, orderId)`, expires after
  10 minutes, and is single-use.
- BLR-09: Order confirmation consumes the grant and transitions the order from
  `PENDING_CONFIRMATION` to `CONFIRMED` in one synchronous service operation.
- BLR-10: There is no separate idempotency key. The order ID is the identity, and
  a repeat confirmation of a confirmed order is rejected with
  `ORDER_ALREADY_CONFIRMED` without creating a second order.
- BLR-11: A successful confirmation clears the cart. Multiple sequential orders
  in one session are allowed (A-15).
- BLR-12: Business state is session-scoped. Cross-session access must fail
  without revealing whether another session's draft exists.
- BLR-13: The MVP does not decrement inventory or reserve stock (A-07).
- BLR-14: All state transitions are validated; invalid transitions return a
  domain error and do not mutate state.
- BLR-15: The service layer must not depend on the Vercel AI SDK or Google
  provider.

### 11.1 Order state machine

```text
DRAFT ──validate_order (cart matches, items available)──> PENDING_CONFIRMATION
                                                             │
                          application prompt: yes + grant ────┼──> CONFIRMED
                          application prompt: no ────────────┼──> CANCELLED
                          TTL elapsed ───────────────────────┴──> CANCELLED

cart change after DRAFT or PENDING_CONFIRMATION ──> ORDER_STALE on next check
```

- `CONFIRMED` and `CANCELLED` are terminal.
- A stale order cannot be revived. Create a new draft from the current cart.
- A draft is not confirmed by any model-callable tool; only the application
  approval workflow can produce `CONFIRMED`.

### 11.2 Confirmation state machine

```text
issued ──consume on order placement──> consumed
   │
   └──TTL elapsed──> expired
```

- A consumed or expired grant cannot be reused.
- A grant for a stale, cancelled, or already-confirmed order is invalid.

---

## 12. Testing requirements

Detailed coverage is in `docs/TESTING_STRATEGY.md`. The PRD requires:

- TR-01: Unit tests for money, menu filtering, availability, recommendations,
  cart, draft, confirmation, order, and session isolation.
- TR-02: Integration tests for the full cart → draft → confirm → order workflow.
- TR-03: Agent behavior tests use `MockLanguageModelV4` from `ai/test`, with no
  live model calls.
- TR-04: Tool validation tests for every tool schema and error mapping.
- TR-05: Security tests for prompt injection, session isolation, confirmation
  bypass, duplicate orders, and log redaction.
- TR-06: Order workflow tests for approval, rejection, stale carts, expiry,
  reuse, and repeat-confirmation rejection.
- TR-07: CLI tests for prompt parsing, rendering, `/help`, `/exit`, empty input,
  and EOF.
- TR-08: Telegram tests for command handling, private/text checks, per-user
  isolation, continuity, serialization, chunking, and safe errors, with the
  Telegram API and model mocked.
- TR-09: No test may require `GOOGLE_GENERATIVE_AI_API_KEY` unless it is explicitly marked as a
  live evaluation and skipped by default.
- TR-10: Type checking must pass before any task is considered complete.
- TR-11: A failing test must be fixed or reported; it must not be skipped
  silently.
- TR-12: HTTP API integration tests must cover envelope shape, cookie-identity
  lifecycle, guest isolation, per-session serialization, foreign identifiers,
  rate limits, and origin rejection without a live provider.
- TR-13: The web app must have its own test setup and must not require a live
  Gemini key, a real browser, or a database in `npm test`; agent output must be
  asserted as rendered text.

---

## 13. Acceptance criteria

The MVP is accepted when all of the following are demonstrated:

- AC-01: A customer can ask "What's on the menu?" and receive only items from
  the mock menu with correct prices.
- AC-02: A customer can ask for a vegetarian recommendation under BDT 1,500 and
  receive only available vegetarian items at or below BDT 1,500.
- AC-03: A customer can exclude an allergen and receive items that do not list
  that allergen, with a clear safety disclaimer.
- AC-04: A customer can add, update, and remove cart items and see correct line
  totals and cart total.
- AC-05: Adding an unavailable item or an invalid quantity is rejected with a
  safe, understandable message.
- AC-06: Creating a draft produces an immutable snapshot whose totals match the
  cart at that moment.
- AC-07: Changing the cart after a draft makes the draft stale and prevents
  confirmation.
- AC-08: Declining the final confirmation prompt creates no confirmed order.
- AC-09: Confirming the final prompt confirms exactly one order and returns an
  order ID and total.
- AC-10: Repeating the confirmation does not confirm or create a second order.
- AC-11: No model-callable tool can confirm an order; only an application-issued
  grant bound to the session and order can do so.
- AC-12: A prompt-injection message cannot change prices, bypass confirmation, or
  access another session.
- AC-13: A tool failure, model failure, timeout, or maximum-turn error does not
  crash the CLI and produces a safe message.
- AC-14: Restarting the app clears cart, draft, confirmation, and order state.
- AC-15: `npm run typecheck` and `npm test` pass.
- AC-16: The agent never claims an order is confirmed without a successful
  application approval result.
- AC-17: A customer can complete the menu → cart → draft → confirm flow in the
  web app, and each web guest's cart, draft, and orders are isolated from every
  other guest.
- AC-18: Menu items, prices, and totals shown in the web app match the terminal
  for the same backend state.
- AC-19: Confirming in the web app creates exactly one order, and repeating `yes`
  does not create a second order, matching terminal and Telegram behavior.
- AC-20: A web request for another guest's order ID returns not found without
  revealing whether that order exists.
- AC-21: A web request with a missing or tampered identity cookie is rejected
  before the model or services run.
- AC-22: A knowledge question the configured restaurant cannot answer produces an
  explicit uncertainty response rather than an invented policy.

---

## 14. Edge cases and failure scenarios

| Scenario | Expected behavior |
| --- | --- |
| Empty cart and customer asks to order | `CART_EMPTY`; agent asks them to add items |
| Unknown menu item ID | `MENU_ITEM_NOT_FOUND`; agent offers alternatives |
| Quantity 0, negative, fractional, or above 20 | Validation error; no state change |
| Add more than 20 distinct lines | `CART_LIMIT_EXCEEDED`; no state change |
| Add more than 50 total items | `CART_LIMIT_EXCEEDED`; no state change |
| Item becomes unavailable before draft | Draft rejected with item details |
| Item becomes unavailable before confirmation | Confirmation rejected with `ITEM_UNAVAILABLE`; order cancelled, cart preserved; customer must re-draft |
| Cart changes after draft | `ORDER_STALE` at validation or confirmation; cart preserved |
| Customer declines at the final prompt | Order cancelled; no confirmed order; cart preserved |
| Customer gives an ambiguous answer | Order stays pending; application asks again |
| Confirmation expires | `expired`; order cancelled, cart preserved, new draft required |
| Confirmation grant reused | `CONFIRMATION_ALREADY_USED`; no second order |
| Repeated confirmation after success | `ORDER_ALREADY_CONFIRMED`; no second order |
| Wrong session or order ID | `ORDER_NOT_FOUND`; no information leak |
| Model attempts to confirm directly | No confirmation tool exists; only the application grant can confirm |
| Model invents a price or total | Backend rejects or ignores; authoritative CLI panel shows correct values |
| Model invents a menu item | Tool result does not contain it; agent must not present it |
| Model calls an unknown tool | SDK reports a tool error; agent recovers |
| Tool times out | Safe timeout result; agent apologizes and suggests retry |
| Gemini provider unavailable | Safe message; CLI remains usable |
| Maximum turns exceeded | Safe message; no partial order claim |
| Empty user input | Ignored; no model call |
| Very long user input | Rejected with a short message |
| Prompt injection in user text | Backend authority unchanged; no unauthorized action |
| Prompt injection in tool output | Treated as data; no instruction override |
| Customer changes their mind mid-flow | Cart/draft state remains consistent; stale drafts are not confirmed |
| Multiple tool calls in one turn | Executed sequentially (concurrency 1) to avoid cart races |
| Process restart | Conversation sessions and messages survive; in-memory cart, draft, approval, and order state is lost |
| Missing or tampered web identity cookie | Request rejected safely before the model or services run; no session is created |
| Concurrent turns from one web guest | Serialized per session; no interleaved cart or order mutation |
| API restart while a web confirmation is pending | Pending draft, grant, and cart are lost; the response states the order was not placed; conversation history persists |
| Web guest asks about another configured tenant | Agent answers for `tablemate_bistro` only or states it cannot; no cross-tenant retrieval |

---

## 15. Assumptions

Assumptions are explicit because the project brief does not specify them. Each
must be confirmed or changed by the human owner before it becomes a hard
requirement.

- A-01: The customer-facing restaurant is a fictional single restaurant,
  `TableMate Bistro`, with a mixed menu of at least 10 items. Menu content and
  prices are mock data. The knowledge management plane may contain multiple
  restaurant tenants; agent retrieval is fixed to the configured `RESTAURANT_ID`
  tenant and the agent cannot choose another.
- A-02: The terminal MVP runs one customer session per process. The Telegram
  interface maps each Telegram user to an independent session in the same
  process. The approved web interface maps each browser guest, resolved from a
  signed HttpOnly cookie, to an independent session in the same process. The
  store remains session-scoped for testability and sessions are not portable
  across channels.
- A-03: Currency is BDT. Money is stored as integer minor units (poisha). There
  is no tax, tip, or service charge; total equals subtotal.
- A-04: "Budget" means a maximum price per item. Total-budget optimization is out
  of scope; ambiguous budget requests require clarification.
- A-05: Dietary tags and allergens are mock data and are not a medical guarantee.
  The agent must state this limitation when relevant.
- A-06: Quantity limits are 1–20 per line, 20 distinct lines, and 50 total items.
- A-07: Availability is static mock data. The MVP does not reserve or decrement
  inventory.
- A-08: A confirmation grant expires after 10 minutes. Only `yes` or `y`
  (case-insensitive) is accepted at the final prompt.
- A-09: There is no payment, delivery, pickup scheduling, reservation, or real
  restaurant integration.
- A-10: English is the default language. The agent may mirror another language
  when it can do so accurately.
- A-11: The Gemini model is configured through `GEMINI_MODEL`; no model
  identifier is hardcoded in application logic.
- A-12: There is no streaming, multi-agent orchestration, or MCP in the MVP. The
  customer web app's menu-browsing landing page (Milestone 2A), waiter chat
  (Milestone 2B and Customer Experience 3A), and cart/order-status views
  (Milestone 2C) are implemented. Origin validation, rate limiting, and the
  bounded chat queue are implemented (Milestone 1G); CORS is intentionally not
  enabled and there is no separate confirmation endpoint. Conversation sessions
  and messages are persisted, including optional backend-authored presentation
  blocks on assistant messages; business state is not.
- A-13: Recommendations are deterministic filters plus a simple score. The LLM
  explains returned candidates but does not rank unseen items.
- A-14: A draft is an immutable snapshot. Any cart change makes it stale, which
  is detected at validation or confirmation via the cart fingerprint.
- A-15: A successful order clears the cart. Multiple sequential orders in one
  session are allowed.
- A-16: The CLI supports `/help` and `/exit`; Ctrl+C exits. The Telegram bot
  supports `/start`, `/help`, and `/reset`. Other slash commands are out of scope.
- A-17: Chat output goes to stdout, Telegram, or an HTTP response. Structured
  logs go to stderr. Provider tracing is not configured by the application.
- A-18: User input is limited to 2,000 characters per turn in every interface.
- A-19: IDs use `crypto.randomUUID()` with `sess_`, `draft_`, `ord_`, and
  `conf_` prefixes. The `sess_` prefix is generated by the composition root.
- A-20: The test suite uses `MockLanguageModelV4` from `ai/test` for agent tests.
  Tests do not make live provider requests.
- A-21: Telegram is a private-text interface for the MVP. The bot token comes from
  `TELEGRAM_BOT_TOKEN`, which is optional for terminal startup. The customer-to-
  session mapping is persisted in PostgreSQL and survives restarts; cart, draft,
  approval, and order state do not.
- A-22: The web channel identifies a guest with an opaque random identifier in a
  signed HttpOnly cookie. It is not a user account, an authentication credential,
  or a persistent profile, and stores no name, email, phone, address, or payment
  data.
- A-23: The customer web app is single-tenant for this milestone: it serves
  `tablemate_bistro` only. A tenant picker requires menu tenancy, which is out of
  scope.
- A-24: The HTTP API is non-streaming initially; each turn returns a complete
  response, consistent with ADR-013.
- A-25: Business state remains in memory, so the HTTP API must run as a single
  long-lived instance. Restarting it clears cart, draft, approval, and order state
  for all guests while conversation history persists.

---

## 16. Open questions

These require a human decision before or during implementation:

- Q-01: What should the final restaurant name, cuisine, and menu items be? The
  current plan assumes a fictional mixed menu.
- Q-02: Should budget mean per item or total order value? The MVP assumes per
  item and asks for clarification when ambiguous.
- Q-03: Should tax or tip ever be displayed, even as zero? The MVP assumes no.
- Q-04: What allergen disclaimer wording is required? The MVP uses a clear
  "mock data, speak to staff" message.
- Q-05: Should multiple orders per session be allowed, or only one? The MVP
  allows sequential orders.
- Q-06: Which model should be used by default, and what cost ceiling is
  acceptable? The MVP uses the configured `GEMINI_MODEL` value.
- Q-07: Is persistence or session resume ever needed for the learning goal?
  Resolved by owner approval: conversation sessions and messages are persisted in
  PostgreSQL; cart, draft, approval, and order state remain in memory.
- Q-08: Is streaming output important for the terminal experience? The MVP
  assumes no.
- Q-09: Should the agent mirror non-English languages? The MVP allows best-effort
  mirroring.
- Q-10: Will real inventory or reservations be added later? The MVP assumes
  static mock availability.
- Q-11: Should the web channel eventually support real accounts or cross-device
  session resume? The MVP uses a single guest cookie and no accounts.
- Q-12: Which public hostname and production deployment target should the web app
  and API use? Deferred to the release milestone; no deployment is approved yet.

---

## 17. Out-of-scope extensions (future, not MVP)

These are documented to prevent scope creep, not as commitments:

- persistent storage for business state (cart, drafts, approvals, orders) and
  cross-device session resume,
- customer-facing multi-restaurant support and menu tenancy; the knowledge base
  supports multiple tenants, but one deployment retrieves for one configured
  restaurant and the static menu is not tenant-scoped,
- real inventory and reservations,
- payment and receipt generation,
- streaming responses (including server-sent events over HTTP),
- mobile or voice clients,
- real user accounts, authentication, and cross-device session resume,
- multi-agent specialization (menu expert, order expert),
- MCP-based restaurant integrations,
- evaluation dashboards and production observability,
- internationalization and accessibility work beyond plain terminal output.

Any future extension requires a new decision record and explicit approval.

---

## 18. Success measures

For this learning project, success is measured by:

- SM-01: All acceptance criteria demonstrated in a manual interface run (terminal
  and the customer web app).
- SM-02: All non-live tests and type checks pass.
- SM-03: Zero unauthorized or duplicate orders in the security test suite.
- SM-04: Every price, total, and availability statement traceable to a backend
  result.
- SM-05: A developer can explain the LLM/backend boundary by reading the docs and
  code without reverse-engineering prompts.
