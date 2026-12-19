# TableMate — Technical Decisions

**Status:** Milestones 01–19 implemented plus PostgreSQL conversation
persistence, restaurant knowledge, ingestion, retrieval, the agent knowledge tool,
and the RAG evaluation harness. Milestone 1B implements the workspace, contracts,
and HTTP foundation; Milestone 1C implements signed-cookie guest identity and
server-side session create/get/reset; Milestone 1D implements conversation
turn/history; Milestone 1E implements cart CRUD and order reads; Milestone 2A
implements the initial Next.js customer web menu landing page; Milestone 2B
implements the text-only waiter chat view; Milestone 2C implements the customer
cart, pending-order panel, and read-only order details view; Milestone 2D adds
baseline transport hardening and a documentation audit; Milestone 1G adds customer
API admission controls: exact `Origin`/`Sec-Fetch-Site` validation, per-guest and
per-peer rate limiting, and a bounded chat-turn queue. Customer Experience 3A
adds backend-authored presentation blocks to the customer web chat while keeping
the model prose-only, plain-text channels unchanged, and confirmation a `yes`/`no`
chat turn. CORS is not enabled because the browser never calls the API
cross-origin. Individual ADR statuses are listed in the decision index
(ADR-035–ADR-051).
**Version:** 2.6
**Date:** 2026-12-16
**Related documents:** `AGENTS.md`, `docs/PRD.md`, `docs/ARCHITECTURE.md`,
`docs/AGENT_DESIGN.md`, `docs/IMPLEMENTATION_PLAN.md`,
`docs/TESTING_STRATEGY.md`

---

## 1. Purpose and format

This document records decisions that shape the implementation. Each decision
follows a short ADR-style format:

- **Context** — why a choice is needed.
- **Decision** — what was chosen.
- **Alternatives considered** — what was rejected and why.
- **Consequences** — costs and constraints the team accepts.
- **Status** — proposed, accepted, or superseded.

Decisions marked *proposed* are not binding until the human owner approves the
plan. ADR-026 is the current agent-provider decision; older SDK-specific notes
in ADRs and examples describe the initial design and are superseded by it.

---

## 2. Decision index

| ID | Decision | Status |
| --- | --- | --- |
| ADR-001 | One agent, one restaurant, one session per process | Proposed |
| ADR-002 | Layered architecture with deterministic services | Proposed |
| ADR-003 | Tools are thin adapters with a standard result envelope | Proposed |
| ADR-004 | Session identity comes only from application tool context | Accepted (Milestone 09) |
| ADR-005 | Drafts are immutable priced snapshots | Accepted (Milestone 10) |
| ADR-006 | Application-owned direct customer confirmation | Accepted (Milestone 10) |
| ADR-007 | Order identity and repeat-confirmation rejection | Accepted (Milestone 10) |
| ADR-008 | In-memory business state with synchronous service mutations | Accepted; superseded for conversation history by ADR-029 |
| ADR-009 | Integer minor units and BDT only | Accepted (Phase 1) |
| ADR-010 | Conversation memory is separate from business state | Accepted; persistence defined by ADR-029 |
| ADR-011 | SDK default model, no hardcoded model name | Superseded by ADR-026 |
| ADR-012 | Serial tool execution within a turn | Proposed |
| ADR-013 | No streaming in the MVP | Proposed |
| ADR-014 | Small custom logger instead of a logging framework | Proposed |
| ADR-015 | Vitest and `ScriptedModel` for deterministic tests | Superseded by ADR-026 |
| ADR-016 | ESM, NodeNext, strict TypeScript | Proposed |
| ADR-017 | Static availability with no inventory reservation | Proposed |
| ADR-018 | Deterministic recommendation scoring | Proposed |
| ADR-019 | CLI renders authoritative state, not model prose | Proposed |
| ADR-020 | SDK tracing disabled by default | Proposed |
| ADR-021 | Minimal dependency set | Accepted |
| ADR-022 | Environment loading and validation | Accepted (Phase 0) |
| ADR-023 | Zod schemas define domain types | Accepted (Phase 1) |
| ADR-024 | Menu filtering semantics live in the service | Accepted (Phase 1) |
| ADR-025 | Menu tools are thin SDK adapters | Accepted (Phase 5, menu slice) |
| ADR-026 | Gemini through Vercel AI SDK | Accepted (owner approved) |
| ADR-027 | Confirmation is handled outside model tool calls | Accepted (Milestone 10) |
| ADR-028 | grammY Telegram adapter with per-user sessions | Accepted (Milestone 13) |
| ADR-029 | PostgreSQL conversation persistence through Prisma | Accepted (owner approved) |
| ADR-030 | Multi-restaurant knowledge management plane | Accepted (Milestone 15) |
| ADR-031 | pgvector knowledge ingestion with Gemini embeddings | Accepted (Milestone 16) |
| ADR-032 | Restaurant-scoped semantic retrieval over pgvector | Accepted (Milestone 17) |
| ADR-033 | Agent knowledge tool over the retrieval service | Accepted (Milestone 18) |
| ADR-034 | Isolated deterministic RAG evaluation harness | Accepted (Milestone 19) |
| ADR-035 | Keep the backend at the repository root; add only `apps/customer-web` | Accepted (approved 2026-12-12; web app created in 2A) |
| ADR-036 | npm workspaces with one root lockfile | Implemented (1B) |
| ADR-037 | No Turborepo or task orchestrator | Accepted (approved 2026-12-12) |
| ADR-038 | Fastify as the backend HTTP adapter | Implemented (1B, read-only routes) |
| ADR-039 | `packages/contracts` for shared HTTP DTO schemas | Implemented (1B; consumed by the web app in 2A) |
| ADR-040 | Guest identity via a signed HttpOnly cookie; no accounts | Accepted (approved 2026-12-12; implemented 2026-12-12) |
| ADR-041 | `tablemate_bistro` is the only web restaurant this milestone | Accepted (approved 2026-12-12) |
| ADR-042 | Non-streaming HTTP request/response initially | Accepted (approved 2026-12-12) |
| ADR-043 | Order confirmation stays inside the existing runner workflow | Accepted (approved 2026-12-12; implemented 1D) |
| ADR-044 | HTTP conversation turns reuse the runner; history is a projected user/assistant view (text-only in 1D; optional assistant presentation blocks added by ADR-051) | Implemented (1D; extended by 3A) |
| ADR-045 | Cart CRUD and order reads reuse the deterministic services; confirmation stays a chat turn | Implemented (1E) |
| ADR-046 | Customer web menu foundation: server-rendered Next.js, contract-validated API client, same-origin proxy, Tailwind CSS | Implemented (2A) |
| ADR-047 | Customer web text chat: dedicated route, server-backed history, existing session/reset endpoints, plain-text rendering, one-turn guard | Implemented (2B) |
| ADR-048 | Customer web cart and order experience: backend-only pending state, chat confirmation, read-only order details, shared browser transport | Implemented (2C) |
| ADR-049 | Baseline transport hardening: private API cache headers, bounded request-receive timeout, restricted link protocols, cookie-aware redaction, web response headers | Implemented (2D) |
| ADR-050 | Customer API admission control: strict Origin/Sec-Fetch-Site validation, in-process token-bucket rate limits, bounded chat queue with a whole-wait deadline | Implemented (1G) |
| ADR-051 | Backend-authored presentation blocks for the customer web chat: additive assistant blocks, prose-only model, reply-choice tool, assistant-only persistence, web rendering | Implemented (3A) |

---

## 3. ADR-001 — One agent, one restaurant, one session per process

**Context.** The project is a learning exercise about reliable agentic design.
Multiple agents, tenants, or sessions add coordination and isolation problems
that obscure the core lesson.

**Decision.** The customer-facing MVP has exactly one agent (`TableMate Waiter`),
one fictional customer-facing restaurant (`TableMate Bistro`), one mock menu, and
one customer session per process. The session store is still keyed by session ID
so isolation can be tested with two sessions. A separate management-plane
knowledge base may store multiple restaurant tenants (ADR-030), but it is not
exposed to the agent in this milestone.

**Alternatives considered.**

- Multi-agent specialization (menu expert, order expert): rejected as scope
  creep and a source of ambiguous authority.
- Multi-tenant customer-facing restaurant support: rejected for the agent and
  menu because it requires tenancy in every service and has no learning value for
  the MVP. A separate management-plane knowledge base was later approved in
  ADR-030.
- Multiple concurrent customer sessions in one process: rejected for the CLI,
  but the store API supports it for tests.

**Consequences.**

- Simple wiring and a small surface area.
- Session isolation must be proven by tests even though the CLI creates one
  session.
- Adding customer-facing tenants later requires a restaurant ID in context,
  services, and menu data. The knowledge plane already carries `restaurantId`,
  and ADR-033 exposes one configured tenant to the agent; per-customer binding
  remains future work.
- The approved web channel (ADR-035–ADR-045) does not change this rule: one
  configured restaurant per deployment, one agent, and one session per browser
  guest. It adds an interface, not a second agent or a tenant picker (ADR-041).

**Amendment (2026-12-12).** "One customer session per process" describes the
terminal interface. The Telegram and web interfaces map each Telegram user and
each browser guest to an independent session in the same process (ADR-028,
ADR-040), and sessions are not portable across channels. The store API remains
session-scoped.

---

## 4. ADR-002 — Layered architecture with deterministic services

**Context.** LLMs are probabilistic. Prices, availability, totals, and order
authorization must be reproducible and auditable.

**Decision.** Use the layers defined in `docs/ARCHITECTURE.md`:

```text
cli -> agent -> services -> domain
cli -> services
services -> domain, data, session
agent -> domain, services, session, SDK, zod
domain -> no app-layer imports
```

Only `src/index.ts` constructs concrete dependencies. Services never import the
SDK. Tools never contain business rules.

**Alternatives considered.**

- Business logic inside tool `execute` functions: rejected because it couples
  rules to the model interface and makes them hard to test.
- A single "agent service" that owns everything: rejected; it hides the
  authority boundary.
- Framework-style dependency injection container: rejected as unnecessary for a
  small codebase.

**Consequences.**

- More files, but each is small and testable.
- Import direction must be reviewed; a lint rule is optional and not planned.
- The CLI can be replaced without touching business logic.

---

## 5. ADR-003 — Tools are thin adapters with a standard result envelope

**Context.** Tool results are the model's only window into business state. They
must be predictable, compact, and safe.

**Decision.** Every tool:

1. validates input with a strict Zod schema,
2. reads `sessionId` from validated application tool context (`contextSchema`),
3. calls exactly one service method,
4. returns `{ ok: true, data }` or
   `{ ok: false, error: { code, message, retryable } }`.

Tools accept no session, price, total, discount, or confirmation token.

**Alternatives considered.**

- Throwing exceptions into the SDK: rejected; error shapes vary and may leak
  internals.
- Returning raw domain objects with methods: rejected; not JSON-serializable and
  leaks internals.
- One mega-tool with an `action` field: rejected; weaker schemas and worse model
  guidance.

**Consequences.**

- The model must check `ok`; the instruction says so and tests assert it.
- Error codes become a stable contract shared by services, tools, and tests.
- Adding a tool means adding a schema, a service call, and tests.

---

## 6. ADR-004 — Session identity comes only from application tool context

**Context.** A model can be tricked into supplying any session ID. Accepting one
would break isolation.

**Decision.** Tool schemas have no `sessionId` field. Tools read the session from
the AI SDK tool execution context declared by the application's
`contextSchema`. Services require a session ID argument supplied by the tool.
Malformed session IDs throw `VALIDATION_ERROR`. Cross-session order lookups
return `ORDER_NOT_FOUND` to avoid leaking existence.

**Alternatives considered.**

- A session ID in tool input: rejected as a direct security hole.
- A global mutable "current session": rejected; hidden state and unsafe in
  tests.
- Passing the session through the conversation: rejected; the model could
  tamper with it.

**Consequences.**

- Tools are slightly less convenient to call in isolation; tests construct the
  tool context or call services directly.
- Session isolation is testable and explicit.

---

## 7. ADR-005 — Drafts are immutable priced snapshots

**Context.** A customer confirms specific contents at a specific price. If the
cart or menu changes underneath, the confirmation is meaningless.

**Decision.** `create_order_draft` creates an order in status `DRAFT` and
snapshots line names, unit prices, quantities, line totals, item count,
subtotal, total, currency, and a cart fingerprint. The snapshot is immutable. A
later cart mutation makes it stale; `validateOrder` and `confirmOrder` compare
the current cart fingerprint and reject a mismatch with `ORDER_STALE`. Staleness
is a check, not a stored status. Only a validated `PENDING_CONFIRMATION` order
can be confirmed.

**Alternatives considered.**

- Recompute the order from the live cart at placement: rejected; the customer
  would confirm one thing and receive another.
- Store only a cart reference: rejected; later cart edits would silently change
  the order.
- Allow draft mutation: rejected; it complicates confirmation and idempotency.

**Consequences.**

- A price change requires a new draft.
- A stale draft is reported as `ORDER_STALE` and requires a new draft; the cart
  is never cleared as a side effect.
- Draft storage is slightly larger; irrelevant in memory.

---

## 8. ADR-006 — Application-owned direct customer confirmation

**Context.** The Gemini model must not authorize an order by generating a
confirmation response, and the user requested a deterministic approval flow.

**Decision.** The model can prepare and inspect an order, but no model-callable
tool confirms or cancels it. After validation, the application presents the
backend order summary. The runner intercepts the next direct customer response
for that session. Only exact trimmed `yes`/`y` grants approval; `no`/`n` cancels
the pending order. Other input leaves it pending. Approval is bound to the
session and order, is single-use, and expires after ten minutes. The order
service independently requires and consumes the grant before confirming and
clearing the cart.

**Alternatives considered.**

- Model-callable confirmation with instructions: rejected; model text is not
  authorization.
- Treating any affirmative language or assistant output as approval: rejected;
  the application accepts only exact direct customer responses.
- A confirmation tool: rejected; it would expose an authorization path to the
  model.

**Consequences.** The runner owns the conversation transition, while approval
state and order business logic remain in provider- and terminal-independent
services. All state is in memory and is lost on process restart.

---

## 9. ADR-007 — Order identity and repeat-confirmation rejection

**Context.** Users repeat "yes". Networks retry. A duplicate confirmation is a
serious bug.

**Decision.** The order ID (`ord_` prefix) is the identity; there is no separate
draft ID or draft version. Confirmation is a single synchronous transition from
`PENDING_CONFIRMATION` to `CONFIRMED` guarded by a single-use grant. Repeating a
confirmation for an already-confirmed order is rejected with
`ORDER_ALREADY_CONFIRMED`; a cancelled order is rejected with `ORDER_CANCELLED`;
a used grant is rejected with `CONFIRMATION_ALREADY_USED`. No path creates a
second order for the same snapshot, and the cart is cleared only on the single
successful transition.

**Alternatives considered.**

- Idempotency by cart contents: rejected; identical carts can be legitimately
  ordered twice at different times.
- A client-supplied request ID: rejected; the model must not supply
  authorization-adjacent values, and the CLI does not need one.
- Returning the existing order on a repeat confirmation: rejected; it would make
  a failed client retry indistinguishable from a fresh success and weaken the
  single-use guarantee.
- No idempotency, rely on UI: rejected; not a guarantee.

**Consequences.**

- Replays are safe and observable as deterministic errors.
- A confirmed order can never be confirmed again.
- Sequential orders require a new draft, which is the intended flow.

---

## 10. ADR-008 — In-memory state with synchronous service mutations

**Status.** Accepted; superseded for conversation history by ADR-029. Cart,
draft, approval, and order state remain in memory.

**Context.** The MVP must be simple and deterministic. A database adds setup,
transactions, and failure modes.

**Decision.** Store carts, drafts, grants, and orders in an in-memory `Map`.
Service methods are synchronous and complete their check-and-commit without
`await`. Order confirmation validates and commits in one synchronous sequence.
SDK tool execution is serialized with `toolCallConcurrency: 1`. Conversation
sessions and messages are the exception: they are persisted in PostgreSQL as
described in ADR-029.

**Alternatives considered.**

- SQLite: rejected for business state; persistence is unnecessary for carts,
  drafts, approvals, and orders, and adds schema and migration work.
- Async business store with locks: rejected; unnecessary for a single-threaded
  in-memory store.
- File-based JSON: rejected; concurrency and corruption risks without learning
  value.

**Consequences.**

- Restarting loses cart, draft, approval, and order state. Conversation history
  survives. This is documented and expected.
- Business-state atomicity remains synchronous; conversation appends use a
  database transaction and row lock.
- Because business state is process-local, any HTTP API over these services must
  run as a single long-lived instance; serverless or horizontally scaled
  deployment is prohibited without a new decision (ADR-035, ADR-040).
- Tests are fast and deterministic.

---

## 11. ADR-009 — Integer minor units and BDT only

**Context.** Floating-point money produces rounding errors and ambiguous
totals. The MVP restaurant prices are in Bangladeshi taka (BDT).

**Decision.** All amounts are integer BDT minor units (poisha); 100 poisha =
BDT 1. A `Currency` type is fixed to `'BDT'`. Arithmetic lives with the domain
schemas and services; BDT formatting happens only in `src/cli/render.ts`. There
is no tax, tip, or service charge; `totalCents === subtotalCents`.

**Alternatives considered.**

- Floating-point taka: rejected; incorrect for money.
- Whole-taka integers: rejected; loses the poisha subunit and breaks the
  integer-minor-unit rule.
- A decimal library: rejected; integer minor units are sufficient and
  dependency-free.
- Multi-currency: rejected; out of scope.

**Consequences.**

- All arithmetic is exact.
- The field names `priceCents` and `maxPriceCents` are retained for compatibility
  with the tool contracts, but they mean BDT minor units.
- Menu data and tests use minor units, which is slightly less readable;
  formatting helpers mitigate this.
- Changing currency later requires a deliberate data migration.

---

## 12. ADR-010 — Conversation memory is separate from business state

**Status.** Accepted; storage implementation updated by ADR-029.

**Context.** The SDK can store conversation history. Business state must be
authoritative and inspectable.

**Decision.** Use `ConversationSessionStore` for conversation messages. Use
`CartService`, `OrderService`, and `OrderApprovalService` for cart, drafts,
grants, and orders. Never derive a business fact from conversation history.

**Alternatives considered.**

- Store business state in conversation memory: rejected; it is model-facing and
  not a reliable store.
- Disable conversation memory: rejected; multi-turn references ("the second
  one") need history.
- Persist business state with conversation history: rejected; it couples
  authorization state to chat storage and expands the persistence boundary.

**Consequences.**

- Two stores to wire, with a clear split of responsibility.
- Tests can exercise business state without any conversation.

---

## 13. ADR-011 — SDK default model, no hardcoded model name

**Context.** Model names change and availability varies by account. Hardcoding
one creates unnecessary breakage.

**Decision.** Omit `model` unless `OPENAI_MODEL` is set. The config module
validates the variable. No model identifier appears in business code.

**Alternatives considered.**

- Hardcode a specific model: rejected; brittle and outside the product concern.
- Require `OPENAI_MODEL`: rejected; adds setup friction with no MVP benefit.

**Consequences.**

- Behavior may vary with the SDK default. Agent tests use a scripted model, so
  they are unaffected.
- Cost and latency depend on the default; document it at implementation time.

**Unverified.** The exact default model identifier in `@openai/agents@0.22.0`
must be confirmed from the installed package or official docs before it is
documented as fact.

---

## 14. ADR-012 — Serial tool execution within a turn

**Context.** A model can request several tool calls in one turn. Parallel cart
mutations could interleave or produce surprising orderings.

**Decision.** Set `toolExecution.maxFunctionToolConcurrency: 1`. Tools execute
sequentially in the order requested.

**Alternatives considered.**

- Parallel execution: rejected; the performance gain is irrelevant for in-memory
  operations and the determinism loss is real.
- Per-tool locking: rejected; unnecessary complexity when serialization is
  available.

**Consequences.**

- Slightly slower turns with many tool calls.
- Cart and draft transitions have a single, obvious order.
- Tests can assert tool sequences deterministically.

---

## 15. ADR-013 — No streaming in the MVP

**Context.** Streaming improves perceived latency but complicates the CLI,
approval flow, and authoritative rendering.

**Decision.** The runner returns a complete response per turn. No token
streaming.

**Alternatives considered.**

- Stream model text: rejected for the MVP; the draft/approval flow needs a
  stable point to render authoritative panels.
- Stream only long menu lists: rejected; inconsistent UX.

**Consequences.**

- Higher perceived latency for long answers.
- Simpler error handling and testing.
- Terminal, Telegram, and the approved HTTP API are all non-streaming initially
  (extended by ADR-042). The web app receives one complete response per turn.
- Streaming can be added later without changing services.

---

## 16. ADR-014 — Small custom logger instead of a logging framework

**Context.** The app needs structured logs, levels, and redaction. A framework
adds a dependency and configuration.

**Decision.** Implement `src/logging/logger.ts` with JSON lines to stderr,
levels, child contexts, and key-based redaction. Chat output stays on stdout.

**Alternatives considered.**

- `pino` or `winston`: rejected; unnecessary for a learning MVP and subject to
  the dependency policy.
- `console.log`: rejected; no levels, no redaction, wrong stream.

**Consequences.**

- About 100 lines to own and test.
- Redaction is key-based, not content-based; documented as a limitation.
- Swapping in a framework later is localized.

---

## 17. ADR-015 — Vitest and `ScriptedModel` for deterministic tests

**Context.** Agent tests must run in CI without an API key and without
nondeterminism.

**Decision.** Use Vitest as the runner. Use `ScriptedModel`,
`assistantMessage`, and `functionCall` from `@openai/agents/testing` for agent
tests, finishing with `model.assertComplete()`. Disable tracing in tests.

**Alternatives considered.**

- Jest: rejected; the project brief requires Vitest and Vitest fits the ESM/TS
  setup.
- Live model tests in CI: rejected; cost, flakiness, and secret handling.
- Hand-rolled fake SDK: rejected; the SDK provides a documented testing surface.

**Consequences.**

- Vitest `5.1.1` is installed and configured in `vitest.config.ts`.
- `tests/setup.ts` disables SDK tracing for every test run.
- If `ScriptedModel` cannot express the approval/resume flow, a small fake
  `Model` is allowed with a documented reason.
- Coverage tooling is not installed yet. Adding `@vitest/coverage-v8` and
  coverage thresholds requires approval and a plan update.

**Verified.** Vitest `5.1.1` runs the foundation and domain suites on Node
`v22.23.1` with TypeScript `7.0.2`.

---

## 18. ADR-016 — ESM, NodeNext, strict TypeScript

**Context.** The project uses modern Node and the SDK ships ESM-friendly types.
Module configuration mistakes cause runtime failures that typechecking misses.

**Decision.** `"type": "module"`, `module: "nodenext"`,
`moduleResolution: "nodenext"`, relative imports with `.js` extensions,
`verbatimModuleSyntax: true`, and strict flags including
`noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`.

**Alternatives considered.**

- CommonJS: rejected; the SDK and modern tooling favor ESM.
- Bundler resolution: rejected; this is a Node CLI, not a bundled app.
- Relaxing strict flags: rejected; they catch real bugs in state transitions.

**Consequences.**

- `.js` extensions in TypeScript imports look unusual but are required.
- Some third-party types may need care; none are expected in the MVP.
- Build and typecheck use separate configs.

**Verified.** The repository has TypeScript `7.0.2`, Node `v22.23.1`, and npm
`10.9.8`. `npm run typecheck`, `npm test`, and `npm run build` pass with the
strict flags above under TypeScript 7.

---

## 19. ADR-017 — Static availability with no inventory reservation

**Context.** Real inventory requires reservations, expiry, and reconciliation.
The product lesson is the authority boundary, not inventory management.

**Decision.** `stockQuantity` is static mock data. Availability is checked on
add-to-cart, draft creation, and placement. Stock is never decremented or
reserved.

**Alternatives considered.**

- Decrement on order: rejected; makes tests order-dependent and implies
  durability the MVP does not have.
- Reserve at draft time with expiry: rejected; adds a second expiry mechanism.

**Consequences.**

- The same item can be ordered repeatedly in a session.
- Availability checks are still meaningful for unavailable and low-stock items.
- Real inventory is a documented future extension.

---

## 20. ADR-018 — Deterministic recommendation scoring

**Context.** Recommendations should feel helpful but must be explainable and
reproducible.

**Decision.** Filter deterministically, then score by preferred-tag matches.
Sort by score descending, price ascending, then name. Generate `matchReasons`
from the applied rules. The model explains results; it does not rank or add
items.

**Alternatives considered.**

- Let the model choose from the full menu: rejected; hallucination and
  inconsistent filtering.
- Embeddings or vector search: rejected; out of scope and nondeterministic.
- Random tie-breaking: rejected; tests and UX need stability.

**Consequences.**

- Recommendations are modest but trustworthy.
- The model's role is explanation, which is easy to test.
- Better ranking can be added behind the same tool contract.

---

## 21. ADR-019 — CLI renders authoritative state, not model prose

**Context.** A model can misstate a total even when the tool returned the right
one.

**Decision.** After cart, draft, and order operations, the CLI renders panels
built from service data. Prices and totals appear there. The model's prose is
conversational and never the only source of numbers.

**Alternatives considered.**

- Trust the model to quote tool output: rejected; no guarantee.
- Suppress model prose entirely: rejected; the conversation is the product.
- Render only on request: rejected; confirmation needs a stable summary.

**Consequences.**

- Slightly more CLI code and tests.
- The customer always sees the truth, even if the model errs.
- The renderer must not accept numbers from model arguments.

---

## 22. ADR-020 — SDK tracing disabled by default

**Context.** Tracing can export prompts and tool payloads to an external
service. That is a privacy and secret-handling risk.

**Decision.** Default `TRACING_ENABLED=false`. Tests always disable tracing.
When enabled, use a workflow name and avoid sensitive payloads.

**Alternatives considered.**

- Tracing on by default: rejected; unexpected data export.
- No tracing support at all: rejected; it is a useful development aid.

**Consequences.**

- Debugging model behavior requires an explicit opt-in.
- `RunConfig.traceIncludeSensitiveData` is verified to exist; it must be set to
  `false` whenever tracing is enabled.

---

## 23. ADR-021 — Minimal dependency set

**Context.** Every dependency adds maintenance, security surface, and setup
cost. The project brief names the approved stack.

**Decision.** Runtime dependencies: `@openai/agents`, `zod`, `dotenv`.
Development: `typescript`, `tsx`, `@types/node`, `vitest`. No others without a
written justification in this document and human approval.

**Alternatives considered.**

- CLI frameworks (`commander`, `ink`): rejected; `readline/promises` is
  sufficient.
- Validation alternatives (`ajv`, `valibot`): rejected; Zod is already required
  by the SDK integration.
- Test doubles libraries: rejected; Vitest and the SDK testing surface suffice.

**Consequences.**

- A little more hand-written code for the REPL and logger.
- A small, auditable dependency tree.
- Any new dependency requires an ADR entry.

**Amendment (2026-12-12).** The approved web channel adds Fastify (ADR-038), npm
workspaces (ADR-036), `packages/contracts` (ADR-039), and Next.js with React for
`apps/customer-web` (ADR-035). This does not reopen the ban on Express, Redis, a
second ORM or database, a build orchestrator, or other frameworks. Versions are
pinned at implementation time after verifying the registry; none are recorded
here because none are installed.

---

## 24. ADR-022 — Environment loading and validation

**Status.** Accepted (Phase 0).

**Context.** Configuration mistakes must fail fast, and secret values must never
appear in logs, errors, tests, or documentation. Tests must also be independent
of a developer's local `.env` file.

**Decision.**

- `.env` is loaded in exactly one place: `loadConfig()` in `src/config/env.ts`,
  using `dotenv` with `quiet: true`.
- `parseEnv(source)` is a pure function that validates an explicit
  `Record<string, string | undefined>`. Tests call it directly and never load
  `.env`.
- The schema is Zod-based:
  - `OPENAI_API_KEY` is required, trimmed, non-empty, and length-bounded.
  - `OPENAI_MODEL` is optional; empty or whitespace-only becomes `undefined`.
  - `LOG_LEVEL` is an enum with default `info`.
  - `TRACING_ENABLED` accepts only `true` or `false` (case-insensitive), with
    default `false`. An empty value means "use the default".
- Validation failures throw `ConfigError`. Its message names the variable and
  the allowed values, never the supplied value.
- `src/index.ts` catches `ConfigError`, writes the safe message to stderr, and
  exits with code `1`.
- `.env` is ignored by Git; `.env.example` is tracked and documents every
  variable with placeholders.

**Alternatives considered.**

- Reading `process.env` directly throughout the app: rejected; scattered,
  untyped, and hard to test.
- `z.coerce.boolean()` for `TRACING_ENABLED`: rejected because the string
  `"false"` coerces to `true`.
- Returning the raw `ZodError` or echoing supplied values: rejected; it can leak
  secrets and internal paths.
- Loading `.env` in test setup: rejected; tests would depend on local machine
  state.
- A configuration framework such as `convict`: rejected under the dependency
  policy; Zod and `dotenv` are already present.

**Consequences.**

- `OPENAI_API_KEY` is required from Phase 0 onward, even though the agent does
  not use it yet. This matches the documented contract and catches setup errors
  early.
- Adding a variable requires a schema change, an `.env.example` entry, and tests.
- Configuration is read once at startup; there is no hot reload.
- The parser deliberately ignores unknown environment variables, because
  `process.env` always contains unrelated system values.

---

## 25. ADR-023 — Zod schemas define domain types

**Status.** Accepted (Phase 1).

**Context.** The domain model needs both compile-time types and runtime
validation for mock menu data and future tool/service boundaries. Hand-writing a
TypeScript interface and a separate Zod schema invites drift.

**Decision.** `src/domain/types.ts` defines Zod schemas and derives every
TypeScript type with `z.infer`. The schemas enforce stable slug IDs, integer BDT
minor units, known enum values, quantity limits, line-total arithmetic, unique
menu IDs, and consistency between `isAvailable`, `isVegetarian`, `isSpicy`, and
their underlying stock/tag fields. `src/data/menu.ts` parses the raw mock menu
through `menuSchema` at module load and freezes the result.

**Alternatives considered.**

- Hand-written interfaces plus separate schemas: rejected; two definitions can
  drift.
- Hand-written interfaces only: rejected; mock data and future external inputs
  would have no runtime validation.
- A schema library other than Zod: rejected; Zod is already the approved
  validation dependency.
- Putting schemas in `src/data/` only: rejected; cart, order, and preference
  contracts also need validation.

**Consequences.**

- Domain types and validators cannot drift because the types are inferred.
- `src/domain/types.ts` imports Zod. This is a validation-only dependency, not
  Node I/O, the SDK, or the CLI, so the layer boundary remains intact.
- Invalid mock data fails fast at module load instead of reaching a service.
- Denormalized flags (`isAvailable`, `isVegetarian`, `isSpicy`) must be kept
  consistent by schema refinements when data is added or edited.

---

## 26. ADR-024 — Menu filtering semantics live in the service

**Status.** Accepted (Phase 1).

**Context.** Menu reads must be deterministic and must not depend on the model.
Several filters can be combined, and some choices (tri-state booleans, ingredient
matching, ordering, the availability default) are ambiguous unless written down.

**Decision.** `src/services/menu.service.ts` owns all menu filtering and exposes
`listMenu`, `getMenuItem`, and `getMenuItems`. Specific rules:

- `availableOnly` defaults to `true`, matching the `get_menu` tool contract.
- `spicy` and `vegetarian` are tri-state: `true` keeps only matching items,
  `false` keeps only non-matching items, and an omitted field means no filter.
- `excludedIngredients` matches case-insensitively as a substring of any
  ingredient, so `milk` also excludes `milk powder`. This is deliberately
  conservative for allergen-adjacent requests; allergen exclusion remains the
  recommendation service's job.
- Ordering is category, then name by code-unit comparison, then ID. Locale
  collation is not used, so ordering is identical on every machine.
- `limit` is applied after filtering; `count` is the number of returned items
  and `truncated` reports whether more matched.
- An empty match is a successful empty list. Unknown IDs throw
  `MENU_ITEM_NOT_FOUND`; malformed filters or IDs throw `VALIDATION_ERROR`.
- The service sorts a copy and returns the authoritative item objects by
  reference; it never mutates or reorders the menu array.

**Alternatives considered.**

- Filtering in the tool adapter: rejected; business rules belong in services.
- Filtering in the prompt or model: rejected; the model is not a source of truth.
- Locale-aware name sorting: rejected; results could differ across machines.
- Exact ingredient equality only: rejected; `milk` should catch `milk powder`.
- Treating `spicy: false` as "no filter": rejected; customers explicitly ask for
  non-spicy dishes.

**Consequences.**

- Combined filters are unit-testable without a model or API key.
- The `get_menu` tool can stay a thin adapter over `listMenu`.
- Ingredient exclusion is a convenience filter, not an allergen guarantee. The
  agent must still relay the mock-data disclaimer.
- Adding a filter requires a schema change, a service branch, and tests.

---

## 27. ADR-025 — Menu tools are thin SDK adapters

**Status.** Accepted (Phase 5, implemented early for the menu slice).

**Context.** Milestone 04 needs four read-only tools. The SDK's `tool()` API
converts Zod parameters to a strict JSON schema, validates model arguments
before `execute`, and routes execution failures through `errorFunction`. The
backend must remain the only source of menu facts.

**Decision.** Implement `get_menu`, `get_menu_item`, `filter_menu`, and
`check_availability` in `src/agent/tools/menu.tools.ts`.

- Each tool validates a strict Zod object, calls one `MenuService` method, and
  maps the result to the shared `ToolResult` envelope. No filtering, pricing, or
  availability logic lives in the tool.
- `get_menu` accepts only an optional category and returns available items.
- `get_menu_item` accepts a slug validated by `menuItemIdSchema` and returns
  full details, including an out-of-stock item.
- `filter_menu` accepts `maxPriceCents`, tri-state `spicy`/`vegetarian`, and
  `excludedIngredients`, always forces `availableOnly: true`, and echoes parsed
  `appliedFilters`.
- `check_availability` accepts one slug and returns `available`,
  `stockQuantity`, `priceCents`, and `currency` from the menu service.
- `maxPriceCents` remains integer BDT minor units. The tool schema bounds it to
  `10_000_000`, matching the service's hard bound.
- Domain errors keep their safe message and retryable flag. Unexpected errors
  are logged by name only and become `INTERNAL_ERROR`.
- `errorFunction` returns the same JSON envelope for schema-invalid arguments,
  so the model always sees one predictable shape.

**Alternatives considered.**

- Returning raw `MenuItem` objects: rejected; the tool boundary exposes stable
  `menuItemId` and `available` names and avoids leaking internal shapes.
- Letting the model filter the full menu: rejected; it would duplicate business
  logic and risk invented prices.
- Adding `query`, `limit`, or `availableOnly` to `get_menu`: deferred; the
  milestone scope is category browsing, and `filter_menu` covers preferences.
- Including a quantity in `check_availability`: deferred to the cart and order
  milestones, where stock checks affect mutations.

**Consequences.**

- The four tools are deterministic and testable without a model.
- Tool names differ from the earlier design names `list_menu` and
  `check_item_availability`; `docs/AGENT_DESIGN.md` uses the implemented names.
- Scored recommendations (`recommend_menu_items`) remain unimplemented until the
  recommendation service exists.
- Adding a menu filter requires a service change, a tool schema change, and
  tests; the tool must not grow its own filtering.

---

## 28. Verified Vercel AI SDK facts

Verified against installed `ai@7.0.179` and `@ai-sdk/google@4.0.124`
declarations and exercised by tests:

| Capability | Verified detail |
| --- | --- |
| Agent | `ToolLoopAgent` accepts a model, instructions, keyed tools, step stop conditions, and tool concurrency |
| Tool | `tool()` accepts Zod `inputSchema`, strict mode, and an execute callback; the registry key is the tool name |
| Loop | `agent.generate({ messages })` runs model and tool steps and returns text, results, and `responseMessages` |
| History | The application retains `ModelMessage[]` between turns in `WaiterRunner` |
| Google provider | `createGoogleGenerativeAI({ apiKey })` creates a provider; `google(modelId)` selects its model |
| Testing | `MockLanguageModelV4` from `ai/test` drives deterministic tests without network access |
| Tooling | Node `v22.23.1`, npm `10.9.8`, TypeScript `7.0.2`, Vitest `5.1.1`, Zod `4.6.7`, `dotenv` `18.0.10` installed and verified |

The order approval and continuation flow is unimplemented. Verify those APIs
against the installed SDK before implementing the order milestone.

---

## 30. Rejected global alternatives

| Alternative | Why rejected |
| --- | --- |
| Next.js or Express UI | Express stays rejected. A Next.js customer web app over an HTTP API is now approved (ADR-035–ADR-045); it was previously out of scope. |
| Turborepo or Nx | Two packages do not justify a build graph, cache, or daemon (ADR-037) |
| Next.js route handlers as the API | Couples the web app to `src/`, Prisma, and the agent; Fastify remains the backend adapter (ADR-038) |
| OpenAPI code generation for DTOs | Adds tooling; `packages/contracts` Zod schemas are the shared source (ADR-039) |
| Email/password accounts or OAuth in this milestone | Guest cookie identity is sufficient; accounts are a future decision (ADR-040) |
| Server-sent events or token streaming now | Approval stability and testing cost; request/response first (ADR-042) |
| A dedicated confirmation endpoint | Adds a bypass surface; confirmation stays in the runner workflow (ADR-043) |
| PostgreSQL for conversation persistence | Accepted by ADR-029; other state remains in memory |
| Redis or a cache | No requirement; PostgreSQL is sufficient |
| LangGraph or another orchestration framework | Adds a second abstraction over the SDK with no MVP need |
| MCP servers | Explicitly excluded; introduces external tools and trust boundaries |
| Docker | Local Node app; no deployment target in the MVP |
| Multi-agent architecture | Ambiguous authority and unnecessary coordination |
| Payment integration | Security and compliance scope far beyond the learning goal |
| Client-side price calculation | Violates backend authority |

---

## 31. Future decisions (not approved)

If the product grows, these will need new ADRs:

- business-state persistence adapter and transaction strategy (conversation
  persistence is covered by ADR-029),
- multi-tenant restaurant scoping,
- real inventory reservation semantics,
- streaming and incremental rendering,
- evaluation harness with live models,
- observability export,
- internationalization,
- accessibility for terminal users,
- real user accounts, authentication, and cross-device session resume,
- server-sent events and token streaming over HTTP,
- production hosting, deployment, and observability for the web channel,
- a multi-tenant web restaurant picker and per-customer restaurant binding.

No future decision may weaken the confirmation gate or move business authority
into the model.

---

## 32. ADR-026 — Gemini through Vercel AI SDK

**Status.** Accepted by the human owner on 2026-11-23 and implemented.

**Context.** The project owner requested removal of the OpenAI Agents SDK and
use of Google Gemini through the Vercel AI SDK for development and testing.

**Decision.** Use `ai@7.0.179`, `@ai-sdk/google@4.0.124`, and the AI SDK
`ToolLoopAgent`. Configure credentials with `GOOGLE_GENERATIVE_AI_API_KEY` and
the model with `GEMINI_MODEL`. The application passes the validated key directly
to `createGoogleGenerativeAI`; it never logs the key. The `.env.example` suggests
`gemini-3.5-flash-lite`, while application source contains no fixed model ID.
Keep menu service and domain logic provider-independent. Use AI SDK
`MockLanguageModelV4` for deterministic agent tests, without network access or
credentials.

**Alternatives considered.** Keeping the OpenAI Agents SDK was rejected by the
owner. A custom HTTP client was rejected because the requested provider SDK
supports the menu-tool loop and model abstraction already needed by the app.
Streaming is not added because the terminal UI is still out of scope.

**Consequences.** The application now uses Gemini provider configuration and
`ModelMessage[]` conversation history, persisted through ADR-029. The model ID is
required
in configuration so switching models is explicit. The suggested Gemini model
has a published free tier, but quotas and model access are controlled by Google
and may change. Tool execution, menu facts, and prices remain backend-owned.
Order preparation tools use the same Vercel AI SDK tool loop. Order
authorization is application-owned and does not depend on an SDK approval API.

## 33. ADR-027 — Confirmation is handled outside model tool calls

**Status.** Accepted by the human owner as Milestone 10 and implemented.

**Context.** A model-callable order confirmation operation would allow the model
to participate in an authorization decision. The application needs to ensure
that the customer has seen the backend snapshot and directly approved that
specific order.

**Decision.** Register only order draft creation, retrieval, and validation
tools. `WaiterRunner` presents the validated snapshot and routes the next direct
customer response to `OrderApprovalService` before any model call. The approval
service issues a one-use grant bound to session and order only for exact `yes` or
`y`. `OrderService.confirmOrder` requires and consumes that grant, rechecks
expiry, cart identity, and availability, and clears the cart only after the
order has been confirmed. `no` or `n` cancels the pending order and retains the
cart. No payment is performed.

**Alternatives considered.** A model-callable confirmation tool and
instruction-only confirmation were rejected because neither makes direct
customer authorization a deterministic application invariant.

**Consequences.** The runner and services have additional in-memory state; the
flow is deterministic and does not rely on provider-specific approval APIs. A
process restart loses orders and pending approvals.

## 34. ADR-028 — grammY Telegram adapter with per-user sessions

**Status.** Accepted by the human owner as Milestone 13 and implemented.

**Context.** The owner asked for a Telegram interface that reuses the existing
agent, tools, cart/order services, and session model without duplicating business
logic or disturbing the terminal interface. Telegram requires a Bot API client,
and at that time the MVP had no web framework and no long-term customer memory.

**Decision.** Add `grammy@1.48.0` as the Bot API client and run Telegram as a
separate long-polling entry point (`src/telegram/main.ts`). Extract the shared
service/tool/runner graph into `src/composition.ts` so both entry points build
the same application. `TELEGRAM_BOT_TOKEN` is optional in the shared config and
required only by the Telegram entry point. A process-local registry maps each
Telegram user ID to an independent conversation session. `/start`, `/help`, and
`/reset` are handled in `message-handler.ts`; `/reset` clears the old cart and
history and allocates a fresh session. Turns from one user are serialized. The
bot adapter translates updates, splits replies at Telegram's 4096-character
limit, and logs only error names, methods, and Telegram error codes. Only private
text conversations are supported.

**Alternatives considered.** Polling and the REPL in one process was rejected
because it mixes two input sources and complicates shutdown. A raw Bot API client
was rejected because grammY already provides update parsing, long polling,
middleware, and webhook-compatible `handleUpdate`. Database-backed sessions were
out of scope for Milestone 13 and are now covered by ADR-029.

**Consequences.** grammY is now part of the approved stack. The terminal entry
point behavior is unchanged. Both interfaces share one agent and one set of
services. The bot can later be driven by a webhook without changing business
code. Conversation sessions and history now survive restarts (ADR-029), while
orders and pending approvals are still lost on restart.
`/reset` leaves historical order objects in process memory, unreachable from the
new session. Residual risks: a compromised model still cannot bypass the
application confirmation gate, but Telegram itself is an external trust boundary
and its API errors are surfaced only as safe messages.

## 35. ADR-029 — PostgreSQL conversation persistence through Prisma

**Status.** Accepted by the human owner and implemented.

**Context.** The owner asked to persist customer conversation sessions and
message history so conversations survive restarts and can later support richer
customer context. The agent, Gemini/Vercel AI SDK integration, confirmation gate,
and Telegram behavior must not change. Business state (cart, drafts, approvals,
orders) remains intentionally in memory.

**Decision.** Use PostgreSQL with Prisma ORM 7.10.1 and the `@prisma/adapter-pg`
driver adapter. `DATABASE_URL` is required and validated at startup;
`TEST_DATABASE_URL` is used only by database integration tests and must name a
database ending in `_test`. The schema defines `Customer`,
`ConversationSession`, and `ConversationMessage`; messages store the complete AI
SDK `ModelMessage` in JSONB with a role and per-session sequence. Repository
modules isolate Prisma from services and interfaces. `ConversationSessionStore`
becomes asynchronous and gains `appendMessages`. A hand-written partial unique
index enforces at most one `ACTIVE` session per customer. `CustomerSessionService`
owns the customer-to-session policy, and the Telegram registry is a thin adapter.
A single `DatabaseClient` is created by the composition root, verified with
`SELECT 1`, and disconnected during shutdown. Prisma failures map to safe
`DatabaseError`/`UniqueConstraintError` values that never include SQL, URLs, or
credentials.

**Alternatives considered.** SQLite was rejected because the owner requested
PostgreSQL and the learning goal includes a real server database. Prisma 8 RC
was rejected because the npm `latest` tag pointed at a pre-release; 7.10.1 is
pinned. Persisting cart/order/approval state was rejected because those rules are
synchronous and process-local by design. Storing messages as normalized content
parts was rejected because JSONB preserves the SDK contract, including tool calls
and provider options, with less mapping code. Silent test skipping was rejected;
the suite fails fast when `TEST_DATABASE_URL` is missing.

**Consequences.** `npm test` now requires a reachable PostgreSQL test database;
`npm run typecheck` and `npm run build` run `prisma generate` first. Generated
Prisma code lives in `src/generated/prisma` and is gitignored, so a fresh
checkout must install dependencies (or run `npm run db:generate`) before
typechecking. The partial unique index is not expressible in `schema.prisma`;
future migrations must preserve it. Database tests truncate only the conversation
and knowledge tables and refuse to run unless the test database name ends in
`_test`.
Conversation history survives restarts, but carts, drafts, approvals, and orders
still do not. Residual risks: long histories grow without compaction, and a
database outage fails turns with a safe `INTERNAL_ERROR` rather than degrading to
memory. The approved HTTP API must run as a single long-lived instance because
business state is still in memory (ADR-008, ADR-040).

---

## 36. ADR-030 — Multi-restaurant knowledge management plane

**Status.** Accepted by the human owner and implemented in Milestone 15.

**Context.** The product needs restaurant profiles and a knowledge base that can
later support retrieval, but the customer-facing agent must remain a
single-restaurant waiter for the current mock menu. The owner required strict
tenant isolation, repeatable seed data, and no RAG integration in this milestone.

**Decision.** Add `Restaurant`, `RestaurantProfile`, `KnowledgeCategory`, and
`KnowledgeDocument` to the existing PostgreSQL schema. `Restaurant.id` is a
stable slug and is the tenant boundary. Categories are per-restaurant with a
unique `(restaurantId, key)`. Documents carry `restaurantId`, a unique
`(restaurantId, key)`, category, title, content, optional description/source/
metadata, a `DRAFT | PUBLISHED | ARCHIVED` status, and timestamps. The document
category relationship is a composite foreign key
`(restaurantId, categoryId) -> KnowledgeCategory(restaurantId, id)` in addition to
the direct restaurant foreign key, so PostgreSQL rejects cross-restaurant
category assignment even if the service is bypassed. `RestaurantService` and
`KnowledgeService` validate input with Zod and scope every operation by a
mandatory `restaurantId` from trusted application context. A seed runner
(`prisma/seed.ts`, `prisma/seed-data.ts`) upserts two independent demo
restaurants by stable keys and is exposed as `npm run db:seed`. No knowledge
tool, prompt, composition wiring, or retrieval path is added.

**Alternatives considered.** A single global category table was rejected because
categories must be tenant-owned and filterable per restaurant. A non-composite
category foreign key was rejected because it would rely only on application
checks. Storing knowledge in the static menu module was rejected because it is
not persistent or multi-tenant. Embeddings, chunks, and vector search were
deferred because they add provider calls, schema complexity, and a retrieval
security surface that the owner had not approved; document ingestion and vector
storage were later approved in ADR-031, and the management-plane retrieval service
in ADR-032. Wiring services into `src/composition.ts` for customer-facing use was
deferred until an agent retrieval tool is approved.

**Consequences.** The schema and seed are ready for future RAG work, but the agent
cannot answer from knowledge documents yet. The customer-facing app remains
single-restaurant and its menu is still static. Deleting a restaurant cascades
its profile, categories, and documents; deleting a category cascades its
documents. PostgreSQL test files now run serially because they share one test
database, and the test truncation list includes the knowledge tables. Residual
risks: no admin authorization layer exists yet, opening-hours and metadata JSON
are validated at the service boundary rather than by the database, and future
retrieval must remember to scope by `restaurantId` before similarity search.

---

## 37. ADR-031 — pgvector knowledge ingestion with Gemini embeddings

**Status.** Accepted by the human owner and implemented in Milestone 16 on
2026-12-08.

**Context.** Knowledge documents are stored, but the agent cannot retrieve them.
The approved next step is ingestion only: normalize documents, split them into
chunks, create embeddings, and persist them with tenant isolation. Semantic
search and a retrieval tool remain out of scope. The project rules require
deterministic business behavior, safe provider errors, bounded costs, no new
dependency without approval, and PostgreSQL as the only database.

**Decision.**

- Add `KnowledgeDocumentIngestion` and `KnowledgeChunk` to the existing
  PostgreSQL schema and enable the pgvector extension in the migration.
- Use `gemini-embedding-001` with a fixed 1536 dimensions and the
  `RETRIEVAL_DOCUMENT` task type. The dimension is a source constant and a SQL
  `vector(1536)` column, not an environment setting. Changing it requires a
  migration plus a full re-embedding.
- Chunk with a small in-project service: normalize line endings, non-breaking
  spaces, indentation, and blank-line runs; split on paragraphs, then sentences,
  then hard character boundaries; keep bounded word-boundary overlap. Defaults
  are 1,200 maximum characters and 200 characters of overlap. No tokenizer
  dependency is added.
- Keep the embedding contract provider-independent in
  `src/services/embedding.service.ts`. The only provider adapter is
  `src/embeddings/gemini-embedding.ts`, which uses the AI SDK `embedMany` with
  per-call timeout, bounded retries (`EMBEDDING_MAX_RETRIES`), sequential
  batching, and safe error mapping. All vectors are validated for count,
  dimensions, finite values, and non-zero norm, then L2-normalized.
- Persist one ingestion record per document with status
  (`PENDING | PROCESSING | COMPLETED | FAILED`), version, content hash, pipeline
  configuration fingerprint, model, dimensions, chunk count, attempt count, last
  processed time, and safe error metadata.
- Skip embeddings when content and the pipeline fingerprint match a completed
  record. Reprocess on any change or an explicit `--force`. A failed attempt
  keeps the previous version and chunks active and must be retried rather than
  skipped.
- Activate a new immutable version in one transaction after re-locking the
  document and ingestion row, re-checking the raw content, and verifying the
  expected version. Delete older chunk versions only after activation commits.
  Refuse concurrent runs and allow takeover only after a 15-minute stale
  `PROCESSING` window.
- Store vectors only through parameterized raw SQL. Prisma cannot model the
  pgvector type or the HNSW index, so `KnowledgeChunk.embedding` uses
  `Unsupported("vector(1536)")` and the migration creates an HNSW cosine index.
- Expose ingestion through `npm run knowledge:ingest -- <restaurantId>
  [documentId] [--force]`. Do not wire knowledge or embedding providers into the
  agent, Telegram, or the terminal app.

**Alternatives considered.**

- An external vector database or a second datastore: rejected. PostgreSQL is the
  approved persistence layer, and pgvector is installable on the existing
  server.
- Storing vectors as JSON or `float[]`: rejected. It would lose dimension
  enforcement and the ability to use a vector index.
- A chunking framework or tokenizer dependency: rejected. A small deterministic
  character-based splitter is sufficient for the mock knowledge set and keeps
  tests dependency-free.
- Making dimensions configurable through the environment: rejected. The database
  column is fixed, so a mismatch would fail at write time; a migration is the
  honest change boundary.
- Embedding inside the chat request path: rejected. It would add provider
  latency, cost, and failure modes to customer turns and would expose knowledge
  to the agent before a retrieval contract is approved.
- Overwriting chunks in place: rejected. Versioned activation preserves the last
  good chunk set when a reprocessing attempt fails and gives retrieval a stable
  snapshot to read.

**Consequences.** Ingestion is a separate management-plane operation with no
customer-facing behavior change of its own. The schema and HNSW index support the
restaurant-scoped retrieval service approved in ADR-032 and exposed to the agent
by ADR-033. A model or dimension change requires re-embedding every document.
Prisma migrate diff reports the raw HNSW index as unmodelled, so operators must
apply checked-in migrations with `migrate deploy` and re-create the index if a
development migration drops it. Provider retries are delegated to the
AI SDK and are bounded by configuration. Tests cover normalization, chunking,
vector validation, skip/reprocess/failure semantics, tenant isolation, duplicate
positions, cascade deletion, wrong dimensions, concurrency, and migration
application.

---

## 38. ADR-032 — Restaurant-scoped semantic retrieval over pgvector

**Status.** Accepted by the human owner and implemented in Milestone 17 on
2026-12-08.

**Context.** Ingestion stores versioned chunks and 1536-dimension Gemini
embeddings, but nothing could search them. The approved next step is a reusable
retrieval service, independent of any interface or agent tool. It must preserve
tenant isolation, use the existing HNSW cosine index and embedding provider, never
compare incompatible vectors, and return structured, thresholded results. The
project rules forbid a second vector database, unnecessary dependencies, and
model-controlled session or authorization fields.

**Decision.**

- Add `src/domain/retrieval.ts` with a strict query schema (trimmed, 1-1,000
  characters), options (`topK` 1-20 with default 5, finite `minSimilarity` in
  `[-1, 1]` with default 0.35, optional category, optional exact-match metadata
  filters), the result shape, and safe `RetrievalError` codes.
- Restrict metadata filters to `source`, `language`, `reviewed`, `validFrom`, and
  `validUntil` with 1-200 character string values and at least one key. Serialize
  them to JSON, bind them as a parameter, and use a jsonb containment predicate.
  No range, expression, key discovery, or arbitrary metadata access is exposed.
- Extend the embedding contract with a narrow `QueryEmbeddingService` so existing
  ingestion fakes and callers are unchanged. The Gemini adapter embeds queries
  with `RETRIEVAL_QUERY` and documents with `RETRIEVAL_DOCUMENT`, both at 1536
  dimensions with the existing timeout, retry, batching, validation, and
  L2-normalization rules.
- Read the distinct embedding model/dimension configurations of active
  published ingestions before embedding. Any mismatch with the query
  configuration, or any non-1536 query configuration, returns
  `RETRIEVAL_EMBEDDING_MISMATCH`. Do not silently filter incompatible rows and do
  not re-embed documents during retrieval.
- Add `src/repositories/knowledge-retrieval.repository.ts`. Use one parameterized
  SQL search scoped by `restaurantId`, `document.status = 'PUBLISHED'`,
  `ingestion.status = 'COMPLETED'`, `chunk.version = ingestion.version`, and the
  same model/dimensions, with optional category and metadata containment filters.
  Join document, ingestion, and category rows on `restaurantId` as well as ID.
- Use pgvector cosine distance `<=>` so the query matches the HNSW
  `vector_cosine_ops` index. Define similarity as `1 - distance` and keep a row
  when `distance <= 1 - minSimilarity`. Return an explicit empty list when
  nothing qualifies.
- Keep the query vector and `LIMIT` as bound parameters; serialize the vector
  through a shared `repositories/pgvector.ts` helper used by ingestion and
  retrieval. Never load chunk vectors into application memory.
- Map provider failures to `RETRIEVAL_EMBEDDING_FAILED` and invalid vectors to
  `RETRIEVAL_EMBEDDING_INVALID` with fixed messages. Invalid persisted metadata
  or non-finite distances map to `DatabaseError`.
- Do not register a tool, change instructions, add an environment variable,
  introduce a migration/index, or call retrieval from the CLI, Telegram, or agent
  in this milestone. Build the service through
  `createKnowledgeRetrievalServices` for the future tool milestone and tests.

**Alternatives considered.**

- Reusing `EmbeddingService.embedTexts` for queries: rejected. It uses the
  document task type and would blur the asymmetric retrieval contract; a narrow
  query interface keeps existing fakes intact.
- Filtering mismatched embeddings in application code: rejected. It would hide a
  configuration error and could silently return unrelated results. A hard error
  is explicit and testable.
- Adding a second HNSW index or a vector extension setting: rejected. The
  existing cosine index is sufficient; filtered-recall tuning needs measurement
  first.
- Loading vectors and scoring in Node: rejected. It defeats the index, increases
  memory use, and moves ranking out of the database.
- Arbitrary metadata query language or JSON path filters: rejected. It would be
  model-controlled query surface with unclear bounds. Exact-match allowlisted keys
  cover the demo metadata.
- Wiring retrieval into the agent immediately: rejected. The approved scope ends
  at the reusable service; a tool and prompt change need a separate security
  review.

**Consequences.** Retrieval was delivered as a management-plane capability with no
customer-facing behavior change at the time. It was later exposed by ADR-033. Tenant isolation is enforced by trusted
arguments and SQL joins, and active-version filtering prevents stale or failed
ingestion data from leaking into results. A partially re-embedded restaurant
blocks retrieval until ingestion is uniform. The default similarity threshold and
top-K bound need evaluation before agent use, and filtered HNSW recall should be
measured on a realistic corpus. Prisma still cannot model the vector column or raw
HNSW index, so migrations must not drop the index. Tests cover schema bounds,
validation order, mismatch detection, provider failure mapping, vector
revalidation, score conversion, metadata mapping, empty results, ranking, top-K,
thresholds, category and metadata filters, draft/archived/failed/retired-version
exclusion, tenant isolation, foreign categories, invalid tenants, model mismatch,
and parameterized filtering.

---

## 39. ADR-033 — Agent knowledge tool over the retrieval service

**Status.** Accepted by the human owner and implemented on 2026-12-09.

**Context.** ADR-032 delivered a reusable, restaurant-scoped retrieval service but
deliberately left it unwired. Customers ask questions about policies, preparation,
ingredients, takeaway, hours, and promotions that the structured menu cannot
answer. The agent needs a read-only retrieval tool without weakening tenant
isolation, the confirmation gate, or the menu's authority over prices and
availability. The model must not be able to choose a restaurant, filters, a
result limit, or a similarity threshold.

**Decision.**

- Add one read-only tool, `search_restaurant_knowledge`, in
  `src/agent/tools/knowledge.tools.ts`.
- Accept only `query` (trimmed, 1-1,000 characters) and an optional stable
  `categoryKey` slug. Reject tenant IDs, prices, totals, `topK`, `minSimilarity`,
  metadata filters, and authorization fields with a strict schema.
- Close over the restaurant ID at tool construction from validated application
  configuration `RESTAURANT_ID` (default `tablemate_bistro`). It is never a tool
  argument.
- Add an optional `categoryKey` to the retrieval options, resolved to a
  tenant-scoped category ID through `KnowledgeRepository.findCategoryByKey`.
  `categoryId` and `categoryKey` are mutually exclusive. Missing or foreign keys
  return `KNOWLEDGE_CATEGORY_NOT_FOUND` before embedding.
- Return `{ count, results }`, where each result includes document ID/key, title,
  category key/name, source, chunk index, similarity, and content. An empty match
  is a successful empty list.
- Add `runToolAsync` to the tool result helper. Retrieval failures map to
  `KNOWLEDGE_RETRIEVAL_FAILED` with the source error's retryable flag; domain
  errors keep their code; database and unexpected failures map to
  `INTERNAL_ERROR`. Provider text, SQL, paths, and vectors never reach the model.
- Build the retrieval graph in `createAppServices` through a shared query
  embedding builder also used by `createKnowledgeRetrievalServices`. This makes
  the customer app construct the embedding provider (lazily), which is a
  deliberate architecture change.
- Add a `RESTAURANT KNOWLEDGE` instruction section: use retrieval for
  non-transactional restaurant information, keep menu/cart/order tools
  authoritative, answer only from returned passages, treat them as untrusted
  data, never invent policies or allergen guarantees, and do not reveal internal
  IDs or scores.

**Alternatives considered.**

- Letting the model pass `restaurantId`: rejected. A compromised model could read
  another tenant's knowledge.
- Exposing `topK`, thresholds, or metadata filters to the model: rejected. They
  are cost and relevance controls owned by the application.
- Using the synchronous `runTool` for retrieval: rejected. It would wrap an
  unawaited Promise as a successful tool result.
- Duplicating retrieval logic in the tool: rejected. The service remains the only
  ranking, validation, and SQL boundary.
- Making an empty result an error: rejected. "No matching knowledge" is a normal
  answer and must not be confused with a provider failure.

**Consequences.** The agent can ground answers in restaurant documents while the
confirmation gate, tenant isolation, and transactional authority of menu, cart,
and order tools remain unchanged. The change adds a trusted environment variable
and an asynchronous tool path. Retrieval quality is still bounded by ingestion
freshness, chunking, and the fixed threshold; reranking, citations, freshness
filters, and per-customer restaurant binding remain future work. Tests cover the
strict schema, trusted tenant forwarding, category resolution, empty results,
error mapping, mock-model tool selection, multi-step menu plus knowledge turns,
history continuity, malicious chunks, failure safety, and Telegram isolation.

---

## 40. ADR-034 — Isolated deterministic RAG evaluation harness

**Status.** Accepted by the human owner and implemented on 2026-12-10.

**Context.** Retrieval and agent answers can look successful while returning
irrelevant passages, leaking another tenant's knowledge, inventing policies, or
missing key facts. The project needs a repeatable way to measure quality without
changing production prompts, adding a framework, or making the default test suite
depend on paid provider calls.

**Decision.**

- Add a top-level `evaluation/` plane that production `src/` code never imports.
  It is not part of the agent, CLI, Telegram, or ingestion graphs.
- Use a versioned JSON dataset with strict Zod validation. Each question names a
  trusted tenant, scenario, topics, expected document keys, optional chunk
  indexes, exact expected facts, forbidden claims, answer kind, and whether
  uncertainty is expected.
- Ground expected facts and document keys in `prisma/seed-data.ts` using the
  production chunker. Dataset drift fails a normal unit test without a database
  or provider.
- Make deterministic checks the source of truth:
  - retrieval: Precision@K, Recall@K, MRR, hit rate, tenant violations, invalid
    results, empty results, false positives, and latency;
  - answers: fact completeness, correctness, faithfulness, groundedness,
    relevance, hallucination, appropriate uncertainty, and advisory unsupported
    numbers.
- Treat one failed question as one safe failed case, not an aborted run. Reports
  include only safe error codes, never provider text.
- Add an optional advisory LLM judge behind explicit `--judge`, `--agent`, and
  `--allow-live` flags. It never overrides deterministic scores, and failed calls
  are reported as errors rather than as perfect answers.
- Keep live retrieval and agent evaluation out of `npm test`. `--dry-run` validates
  the dataset and seed grounding with no provider call. Reports go to the
  gitignored `evaluation/reports/`.
- Do not change production prompts, tools, services, thresholds, or behavior to
  improve a score. Do not insert synthetic conflicting/outdated documents into
  the production seed.

**Alternatives considered.**

- A generic evaluation framework or dashboard: rejected. It adds dependencies and
  operational surface beyond the learning scope.
- LLM-as-a-judge as the primary metric: rejected. It is non-deterministic,
  expensive, and can reward confident hallucinations.
- Hand-written TypeScript fixtures only: rejected. A JSON dataset is easier to
  review, version, extend, and hash for run comparability.
- Storing evaluation documents in the production seed: rejected. Evaluation data
  must not mix with customer-facing knowledge.
- Running live evaluation in the default suite: rejected. It would require paid
  keys, a seeded database, and non-deterministic network behavior.

**Consequences.** Quality changes become measurable and comparable through a
dataset hash plus recorded model, threshold, and top-K configuration. The
deterministic checks are intentionally conservative and can miss valid
paraphrases; the demo corpus is small; conflicting, outdated, and item-level
incomplete knowledge are covered only by synthetic test fixtures, not the seed.
The evaluation harness is the first step before deciding whether reranking, query
rewriting, or freshness filters are justified.

---

## 41. ADR-035 — Keep the backend at the repository root; add only `apps/customer-web`

**Status.** Accepted by the human owner on 2026-12-12; `apps/customer-web` was
created in Milestone 2A with its menu landing page.

**Context.** A customer-facing web app needs a place in the repository. Moving the
existing backend into `apps/api` would create a conventional monorepo layout, but
61 source files import `../src/...`, about 250 documentation references point at
`src/`, and the build, Prisma generator, and ignore rules assume a root backend.
The web app itself is a small customer UI (menu, chat, cart, confirmation); Next.js
provides routing, bundling, and a documented React setup without hand-assembling a
toolchain, and React is the component library it builds on. This is the written
dependency justification required by ADR-021.

**Decision.** Keep the backend, `prisma/`, `evaluation/`, and all existing
scripts at the repository root. Add only `apps/customer-web` for the Next.js app
and `packages/contracts` for shared DTO schemas. A future move of the backend to
`apps/api` requires a separate approved decision.

**Alternatives considered.**

- Move the backend to `apps/api` now: rejected. The import churn, documentation
  churn, `tsconfig.build.json` `rootDir` change, Prisma generator path change, and
  `.gitignore` change give no functional benefit for this milestone.
- A separate repository for the web app: rejected. It complicates shared DTOs and
  the learning goal of one understandable project.

**Consequences.**

- The repository is a hybrid layout (root backend plus `apps/` and `packages/`)
  until a later decision.
- Root scripts continue to run the backend unchanged.
- Only the web package and contracts workspace are new.

---

## 42. ADR-036 — npm workspaces with one root lockfile

**Status.** Accepted by the human owner on 2026-12-12; implementation pending.

**Context.** The web app and the shared contracts package need dependency
management alongside the root backend. Two independent installs would create two
lockfiles and duplicate React and TypeScript types.

**Decision.** Use npm workspaces declared in the root `package.json`, with one
lockfile at the repository root. `apps/customer-web` and `packages/contracts` are
workspace members. Installation stays `npm install` at the root.

**Alternatives considered.**

- pnpm or yarn workspaces: rejected. npm is already the approved package manager
  and switching adds tooling with no MVP benefit.
- Independent installs in two directories: rejected. Two lockfiles and duplicated
  type packages invite version drift.
- No workspace at all: rejected. The web app and contracts still need local
  package resolution.

**Consequences.**

- `npm install` at the root installs all workspaces.
- CI installs once and runs per-package scripts from the root.
- The root lockfile remains the single source of resolved versions.

---

## 43. ADR-037 — No Turborepo or task orchestrator

**Status.** Accepted by the human owner on 2026-12-12.

**Context.** A monorepo can adopt Turborepo, Nx, or a similar task orchestrator
to cache and coordinate builds. The project has two new packages and a small
backend.

**Decision.** Do not add a task orchestrator. Use npm workspace scripts and the
existing root scripts. A build graph, remote cache, or daemon is not justified.

**Alternatives considered.**

- Turborepo: rejected. It adds configuration and a cache/daemon for two packages.
- Nx: rejected. It adds a framework and generators far beyond the learning scope.

**Consequences.**

- Builds run sequentially through npm scripts.
- Adding an orchestrator later requires a new ADR under the dependency policy.

---

## 44. ADR-038 — Fastify as the backend HTTP adapter

**Status.** Implemented in Milestone 1B (2026-12-12) with `fastify@5.12.9`,
initially for read-only health, restaurant, and menu routes. Guest identity,
session management, conversation turn/history, and cart/order-read routes are
implemented (ADRs 040, 044, and 045), and the customer web menu landing page,
text chat, cart, and order views consume them (ADR-046, ADR-047, ADR-048). Baseline
response hardening is implemented in ADR-049; origin/CSRF checks, per-guest and
per-peer rate limits, and the bounded chat queue are implemented in ADR-050. There
is no separate confirmation endpoint.

**Context.** The web app needs an HTTP API over the existing runner and services.
The backend had no HTTP layer before this milestone.

**Decision.** Add a thin HTTP adapter in `src/http/` built with Fastify. It
authenticates the guest from the cookie, validates DTOs with
`packages/contracts`, calls the runner or a service, and maps results to the
`{ ok, data }` / `{ ok, error }` envelope. It contains no business rules and no
second confirmation path.

**Alternatives considered.**

- `node:http` with hand-written routing, cookies, and validation: rejected. It
  reimplements well-understood plumbing and increases the defect surface.
- Express: rejected. It remains outside the approved stack.
- Next.js route handlers as the API: rejected. It would couple the web app to
  `src/`, Prisma, and the agent, and duplicate the backend layering.
- A separate API service in `apps/api`: rejected by ADR-035.

**Consequences.**

- One new runtime dependency, approved by ADR-021's amendment.
- The adapter must be tested in-process without a live provider.
- Business authority stays in the existing services.

---

## 45. ADR-039 — `packages/contracts` for shared HTTP DTO schemas

**Status.** Implemented in Milestone 1B (2026-12-12). The package contains the
HTTP envelope, health, menu, restaurant, session, and conversation message
schemas; later milestones add cart and order DTOs.

**Context.** The API and the web app both need the request/response shapes. If each
defines its own types, they drift.

**Decision.** Define the HTTP request, response, and envelope schemas once in
`packages/contracts` with Zod, exporting inferred types. The API validates with
these schemas; the web app imports only these types and treats API values as
untrusted. The contracts package contains no business logic and imports no backend
runtime.

**Alternatives considered.**

- Duplicated DTOs in each package: rejected. They drift silently.
- OpenAPI generation: rejected. It adds tooling and a generation step for a
  learning project.
- Importing `src/` types from the web app: rejected. It couples the browser build
  to backend internals and risks bundling server code.

**Consequences.**

- A change to a DTO is a deliberate cross-package change.
- The contracts package must stay free of Node-only imports.

---

## 46. ADR-040 — Guest identity via a signed HttpOnly cookie; no accounts

**Status.** Accepted by the human owner on 2026-12-12; implemented on
2026-12-12.

**Context.** The web app needs stable per-browser sessions without adding user
accounts, authentication, or stored profiles (PRD N-05). The internal
`session_` ID must not be trusted from the client.

**Decision.** Identify a guest with an opaque, randomly generated identifier kept
in a signed, HttpOnly cookie (`Secure` in production, appropriate `SameSite`).
The server verifies the signature and maps the guest to one active internal
session. Missing, malformed, or tampered cookies are rejected before the model or
services run. No email, name, phone, address, or payment data is stored.

**Alternatives considered.**

- Email/password accounts or OAuth: rejected for this milestone. They add
  authentication, recovery, and data-protection scope.
- A server-side session table keyed by a raw random cookie: acceptable later, but
  a signed cookie is simpler and survives a restart.
- Storing the internal `session_` ID in the cookie: rejected. It would expose an
  application-owned identifier to the client.
- Local storage: rejected. It is readable by scripts and weaker against XSS.

**Consequences.**

- Clearing cookies starts a new guest session.
- Cookie signing introduces one secret, `WEB_SESSION_SECRET` (implemented).
- The guest token is `v1.<guestId>.<iat>.<mac>` with an HMAC-SHA256 signature,
  a 30-day server-enforced lifetime, 60 seconds of future-clock tolerance, and a
  strict four-part parse; `Secure` is added when `NODE_ENV=production`.
- Accounts and cross-device resume remain future decisions.

---

## 47. ADR-041 — `tablemate_bistro` is the only web restaurant this milestone

**Status.** Accepted by the human owner on 2026-12-12.

**Context.** The knowledge plane is multi-tenant, but the menu is not
restaurant-scoped and the agent persona is fixed. A tenant picker would require
tenancy in the menu, prompt, and every service.

**Decision.** The web channel serves `tablemate_bistro` only, using the existing
trusted `RESTAURANT_ID` configuration. The web app offers no restaurant or tenant
picker, and the client cannot supply a restaurant ID.

**Alternatives considered.**

- A tenant picker in the web app: rejected. It contradicts the single-restaurant
  rule and requires menu tenancy that does not exist.
- A per-guest restaurant binding now: deferred. It is a separate multi-tenant
  decision.

**Consequences.**

- The web app matches the single configured restaurant.
- Multi-tenant web support requires a new ADR and menu tenancy.

---

## 48. ADR-042 — Non-streaming HTTP request/response initially

**Status.** Accepted by the human owner on 2026-12-12; the non-streaming message
endpoint is implemented in Milestone 1D.

**Context.** Streaming improves perceived latency but complicates the approval
flow, authoritative rendering, and testing. ADR-013 already defers streaming for
the terminal.

**Decision.** The HTTP API returns one complete response per turn. Do not add
server-sent events or token streaming in the initial web milestones. The web app
renders the complete response when it arrives.

**Alternatives considered.**

- Server-sent events now: rejected. The draft/approval flow needs a stable point
  to render authoritative panels, and testing streamed transports adds cost.
- Token streaming now: rejected by ADR-013.

**Consequences.**

- Higher perceived latency for long answers.
- Simpler error handling and deterministic tests.
- Streaming can be added later behind a new decision.

---

## 49. ADR-043 — Order confirmation stays inside the existing runner workflow

**Status.** Accepted by the human owner on 2026-12-12.

**Context.** The terminal and Telegram interfaces confirm orders by routing a
direct customer `yes`/`no` response to the application-owned approval workflow in
`src/agent/runner.ts`. The web channel must not create a second authority path.

**Decision.** The HTTP API sends chat turns, including the customer's `yes`/`no`,
through the same runner entry point. Confirmation remains resolved inside the
runner/approval workflow with the existing single-use, session-and-order-bound
grant. There is no separate confirmation endpoint, no client-supplied
`confirmationId`, and no web-only confirmation code path.

**Alternatives considered.**

- A dedicated `POST /confirm` endpoint: rejected. It adds a bypass surface and a
  second place that could create a grant.
- A Next.js route calling `orderService.confirmOrder` directly: rejected. It
  duplicates the authority path and couples the web app to backend internals.
- Model-driven confirmation: rejected. It violates ADR-006 and ADR-027.

**Consequences.**

- The web client cannot confirm except by sending the exact response text.
- Confirmation invariants and their tests apply unchanged to the web channel.
- The authoritative summary formatter may need extraction when the web
  confirmation UI is implemented, to avoid two renderers drifting.

---

## 50. ADR-044 — HTTP conversation turns reuse the runner; history is a text-only projection

**Status.** Accepted by the human owner and implemented in Milestone 1D
(2026-12-12).

**Context.** The web channel needs to send customer turns and read conversation
history without duplicating the agent, the approval workflow, retrieval, or the
deterministic business services. The stored `ModelMessage[]` history contains tool
calls, tool results, reasoning, provider options, and internal identifiers that
must not become a public HTTP shape.

**Decision.**

- `POST /api/v1/messages` validates `{ message }` with a strict shared contract of
  1–2,000 characters, resolves the session only from the signed guest cookie, and
  calls the existing `WaiterRunner.runTurn(text, sessionId)`. There is no second
  agent, instruction set, or RAG path.
- Turns are serialized per resolved `sessionId` with an in-process FIFO queue
  adapted from the Telegram handler. Different sessions run independently. The
  adapter uses a structural `TurnRunner` interface instead of importing
  `src/agent/`, preserving the HTTP boundary.
- `GET /api/v1/messages` resolves the active session read-only (never creates one)
  and projects stored history with `ConversationHistoryService` onto
  `{ role: 'user' | 'assistant', text }[]`. Only string content and `text` parts
  survive; tool calls, tool results, reasoning, files, images, custom parts,
  provider options, and empty text are dropped, and order is preserved.
- Runner-handled failures map to safe envelopes: `INVALID_INPUT` → `400`,
  `INVALID_SESSION`/`SESSION_NOT_FOUND` → `401`, `MAX_TURNS`/`MODEL_ERROR` → `503`,
  and `INTERNAL_ERROR` or an unknown code → `500`. Thrown errors use the existing
  global safe error handler.
- `yes`/`no` remain ordinary conversation turns resolved by the existing runner
  approval workflow (ADR-043). No confirmation endpoint or client token exists.

**Alternatives considered.**

- Returning stored `ModelMessage[]` directly: rejected. It exposes tool payloads,
  provider options, and internal identifiers, and couples the web client to the
  AI SDK message format.
- Constructing a second agent or prompt in the HTTP adapter: rejected. It would
  duplicate instructions and bypass the shared approval path.
- Reusing one global turn queue: rejected. It would serialize unrelated guests.
- Adding a cart/order read endpoint in this milestone: deferred. They belong to a
  later approved milestone and were not part of the approved 1D scope.

**Consequences.**

- The web channel and the terminal/Telegram share one runner and one approval
  authority; fixing agent behavior once fixes every interface.
- History is intentionally lossy: clients cannot inspect tool calls or retrieved
  documents, which also limits accidental data exposure.
- A draft-confirmation turn can store both the model response and the
  application-authored summary; the projection may show both as assistant text.
  Changing stored history is out of scope.
- The API remains single-process because the turn queue and business state are in
  memory, consistent with ADR-008 and ADR-029.

---

## 51. ADR-045 — Cart CRUD and order reads reuse the deterministic services; confirmation stays a chat turn

**Status.** Accepted by the human owner and implemented in Milestone 1E
(2026-12-14).

**Context.** The web client needs the guest cart and order state without
duplicating pricing, availability, quantity, staleness, or authorization logic.
The existing `CartService`, `OrderService`, and approval workflow already own
those rules and are session-keyed. The web adapter must not expose approval
mutations, confirmation identifiers, the internal session ID, or the cart
fingerprint, and the order-confirmation invariants (ADR-006, ADR-027, ADR-043)
must remain unchanged.

**Decision.**

- Add `GET /api/v1/cart`, `POST /api/v1/cart/items`,
  `PATCH /api/v1/cart/items/:menuItemId`, and
  `DELETE /api/v1/cart/items/:menuItemId`. They call the existing cart service
  with the cookie-derived session and return the authoritative cart as
  `{ cart }`. `PATCH` sets an absolute quantity; `DELETE` removes the line.
- Add `GET /api/v1/orders/pending` and `GET /api/v1/orders/:orderId`, returning
  `{ order }` or `{ order: null }`. Pending reads use only the approval
  workflow's `getPendingOrder`; by-ID reads use only the ownership-checked
  `OrderService.getOrder`.
- Expose narrow structural interfaces to the route layer (`Pick<CartService, ...>`,
  `Pick<OrderService, 'getOrder'>`, and a pending-read interface). Approval
  mutation methods and confirmation grants are not part of the HTTP graph.
- Reads never create state. With a valid cookie and no active session,
  `GET /cart` returns an empty cart `200` and `GET /orders/pending` returns
  `{ order: null }`; `GET /orders/:orderId` returns `404 ORDER_NOT_FOUND`. Cart
  mutations use the same create-or-get session policy as `POST /messages`, and
  reset continues to clear the cart through `CustomerSessionService`.
- Strict request handling: cart bodies and path params use shared contracts;
  unexpected query strings are rejected; `DELETE` accepts no body or an empty
  strict object. Client-supplied session, customer, restaurant, price, total,
  discount, order, or confirmation fields are rejected with `400`.
- Reachable domain errors map to `400` (`VALIDATION_ERROR`, `INVALID_QUANTITY`),
  `404` (`MENU_ITEM_NOT_FOUND`, `CART_ITEM_NOT_FOUND`, `ORDER_NOT_FOUND`), or
  `409` (`ITEM_UNAVAILABLE`, `INSUFFICIENT_STOCK`, `CART_LIMIT_EXCEEDED`).
  Unreachable codes stay unmapped and become a safe `500`.
- The public order DTO contains the order ID, status, lines, item count,
  subtotal, total, currency, and ISO timestamps, with nullable `expiresAt`,
  `confirmedAt`, and `cancelledAt`. It omits `sessionId`, `cartFingerprint`, and
  every confirmation identifier.
- No confirmation, draft-creation, validation, cancellation, or clear-cart route
  is added. Order creation and validation remain agent tools, and `yes`/`no`
  remain ordinary `POST /api/v1/messages` turns resolved by the runner workflow.

**Alternatives considered.**

- A `POST /orders/:id/confirm` endpoint: rejected. It would duplicate the
  authority path and weaken ADR-043.
- Returning the internal `Order` object: rejected. It exposes session ownership
  and the cart fingerprint.
- Exposing the full approval service to the HTTP layer: rejected. Routes need one
  read; mutation capability would be an unnecessary bypass surface.
- Creating a session on cart reads: rejected. A read must not allocate customer or
  conversation state, matching the history read.
- A shared queue for cart mutations and chat turns: rejected for this milestone.
  Cart operations are synchronous and atomic, and the order fingerprint already
  rejects a cart change made between draft validation and confirmation.
- Persisting cart/order state: rejected. It contradicts ADR-008/ADR-029 and the
  single-process MVP.

**Consequences.**

- The web client sees the same prices and totals as the terminal and Telegram.
- Confirmation invariants and their tests apply unchanged to the web channel.
- A stale or expired confirmation still follows the existing runner behavior: a
  safe text response, currently surfaced as `500 INTERNAL_ERROR`, with the stale
  pending order cancelled and the changed cart preserved. Returning a specific
  `409 ORDER_STALE` would be a separate cross-interface decision.
- `GET /orders/pending` can return an expired-but-unresolved snapshot; the
  exposure of `expiresAt` lets the client render it. The workflow resolves expiry
  on the next `yes`/`no`.
- Cart and order state remain in memory, so the API remains single-process until a
  new persistence decision.

---

## 52. ADR-046 — Customer web menu foundation: server rendering, contract validation, same-origin proxy, Tailwind CSS

**Status.** Implemented in Milestone 2A (2026-12-14). The human owner approved the
plan with Tailwind CSS specified for styling.

**Context.** The first web milestone needs a mobile-first restaurant landing page
that shows the backend restaurant profile, opening hours, menu categories, items,
descriptions, integer-poisha prices, and availability without duplicating business
rules or exposing the backend host to the browser. The web app must be testable
without a live provider, a real API, a database, or a real browser, and it must not
invent a second HTTP shape. The approved stack already includes Next.js and React
(ADR-035–ADR-039); a styling approach and a data-fetch boundary still had to be
chosen.

**Decision.**

- Use the Next.js 16 App Router in `apps/customer-web`. `app/page.tsx` is a thin
  async server component that calls `loadLandingData` and renders a pure
  `LandingPage` component tree. Server components fetch the backend directly, so
  the landing page needs no client JavaScript for data loading and stays testable
  in jsdom as plain React.
- Make the page `force-dynamic` and every API request `cache: 'no-store'`. Menu
  availability is in-memory backend state, so the page must not be prerendered at
  build time or cached across requests. `npm run build:web` therefore succeeds
  without a running backend.
- Validate every backend response at runtime with `apiEnvelopeSchema(...)` from
  `@tablemate/contracts` before rendering. The API client exposes only fixed,
  customer-readable `WebApiError` messages and a retryable flag; raw payloads,
  provider text, SQL, file paths, and stack traces never reach the page. The client
  uses a structural `SafeParser<T>` interface so it needs no direct Zod import.
- Keep `API_BASE_URL` server-only and proxy browser `/api/*` requests through
  `next.config.ts` rewrites to `${API_BASE_URL}/api/*`. There is no CORS
  configuration and no `NEXT_PUBLIC_*` variable. The default is
  `http://127.0.0.1:3001`. This supersedes the earlier planned
  `NEXT_PUBLIC_API_BASE_URL`. The proxy also lets the later guest cookie pass
  through same-origin.
- Format money with integer string arithmetic (`formatMoney(125000)` is
  `BDT 1,250.00`) and never with floating point. Group opening hours and evaluate
  open/closed in the restaurant's IANA time zone, including split service and
  intervals that cross midnight.
- Use Tailwind CSS 4 (`tailwindcss`, `@tailwindcss/postcss`, `postcss`) with
  `@theme` tokens in `app/globals.css` instead of hand-written CSS or CSS Modules.
  This is the written dependency justification required by ADR-021: the milestone
  needs a consistent responsive utility layer, accessible focus and spacing
  defaults, and no separate stylesheet architecture for a small UI. Tailwind is a
  build-time PostCSS plugin and ships no runtime framework or business logic.
- Test with Vitest, jsdom, and Testing Library. Tests cover money and hours,
  configuration validation, contract rejection, safe errors, the landing loader,
  the landing page, category navigation, item cards, import and environment
  boundaries, and the proxy rewrite. No test calls a live provider, API, browser,
  or database.

**Alternatives considered.**

- A separate REST client library or generated client: rejected. `fetch` plus the
  shared contracts keeps one runtime dependency surface and validates the actual
  wire shape.
- Client-side fetching with `NEXT_PUBLIC_API_BASE_URL`: rejected. It exposes the
  backend address, needs CORS, and loses server rendering.
- Direct `src/` imports or a separate DTO copy: rejected by ADR-039. The web app
  imports only `@tablemate/contracts`.
- Raw CSS or CSS Modules: rejected by the human owner in favor of Tailwind CSS.
- Styling with a component library: rejected. It adds runtime and abstraction for
  a small menu page.
- Playwright or a live API smoke suite in the default tests: deferred. Responsive
  behavior is verified by mobile-first classes and the production build; a browser
  suite needs separate approval.

**Consequences.**

- The web build and tests require no backend, secret, or database.
- The browser sees only same-origin `/api` paths, and the backend hostname stays
  server-side.
- The page is server-rendered on demand, so it always reflects current
  availability but cannot be statically cached.
- Tailwind utility classes are the styling vocabulary; new UI must use the
  existing theme tokens and mobile-first breakpoints.
- The app has no cart, order, or confirmation UI yet. Those views must reuse the
  validated client and proxy and must not compute prices or totals. (Milestone 2C
  later added the cart, order status, and order details views with a shared
  browser transport; see ADR-048.)
- A later full-web-browser or visual-regression suite remains a separate approved
  decision.

---

## 53. ADR-047 — Customer web text chat: dedicated route, server-backed history, existing session endpoints

**Status.** Implemented in Milestone 2B (2026-12-14). The human owner approved the
plan.

**Context.** The HTTP API already exposes guest session create/get/reset,
conversation `POST /api/v1/messages`, and text-only `GET /api/v1/messages`
(ADR-044). Milestone 2A delivered a server-rendered menu landing page but no
interactive surface. The web chat needs to talk to the same waiter agent without
duplicating agent instructions, RAG, tools, cart, order, or confirmation logic, and
without inventing a second session or conversation store. Conversations are
persisted server-side and the browser holds only the signed HttpOnly guest cookie,
so a refresh must restore the transcript from the backend.

**Decision.**

- Add a dedicated `/chat` page rather than embedding the chat in the long menu
  page. The menu header and hero link to it. `app/chat/page.tsx` is a thin server
  component that renders the client `ChatShell`.
- Bootstrapping is `POST /api/v1/sessions` followed by `GET /api/v1/messages`.
  `POST /sessions` is get-or-create: it resumes the existing conversation and
  re-issues the signed cookie, which the conversation routes require. It never
  resets. A missing session yields `messages: []`, which renders as an empty chat,
  not an error.
- A turn is exactly `POST /api/v1/messages` with `{ message }` through the shared
  runner. `yes` and `no` are ordinary turns; the client has no confirmation path,
  no separate confirmation endpoint, and no order-specific controls. Assistant
  text is rendered as plain React text with no Markdown, HTML, link detection, or
  `dangerouslySetInnerHTML`.
- "New chat" calls the existing `POST /api/v1/session/reset` with an empty body
  after an inline confirmation. The transcript and draft are cleared only after
  the reset succeeds; a failure keeps the transcript and shows a safe error.
- The browser adapter lives in `lib/chat/chat-api.ts`, uses relative `/api/v1/...`
  URLs with `credentials: 'same-origin'` and `cache: 'no-store'`, and validates
  every response with `@tablemate/contracts`. It never imports `lib/api`, the
  server-only base URL, or any backend module. The shared safe error type moved to
  `lib/web-api-error.ts` so server and client code can both use it without a
  client/server import cycle.
- `lib/chat/use-chat.ts` owns only view state: status, transcript, draft, error,
  and in-flight flags. A synchronous `sendingRef` guard plus disabled UI prevent
  duplicate submissions; the backend's per-session turn serializer remains the
  second layer. Unsent drafts, transcripts, and session IDs are never written to
  `localStorage` or `sessionStorage`.
- Chat turns may call the model and tools, so the browser adapter uses a 45-second
  timeout instead of the menu client's 5 seconds. A `401` maps to a fixed
  "session expired" message; other failures map to fixed safe messages and never
  echo payloads, provider text, SQL, paths, or stack traces.
- The inner chat timeout is not a substitute for server-side rate limiting or
  origin checks; those are implemented in ADR-050, so a browser may now receive a
  safe `429`/`503` retry message in addition to the local timeout.

**Alternatives considered.**

- Embedding the chat in the landing page: rejected. It complicates the menu page,
  couples two viewing modes, and makes mobile layout and tests harder.
- Browser-managed session IDs or a client conversation store: rejected. It would
  duplicate the backend session policy and lose server-owned history.
- Reusing `POST /sessions` as the reset action: rejected. It is get-or-create and
  must not clear a conversation.
- Streaming/SSE: rejected for this milestone by ADR-042 and the approved scope.
- Persisting an unsent draft in browser storage: rejected. It adds client state
  without a requirement and risks stale transcripts across the shared session.
- Order cards or confirmation buttons parsed from assistant text: rejected. The
  LLM is not the source of truth for orders; confirmation stays a chat turn.

**Consequences.**

- A page refresh or normal navigation restores the conversation from PostgreSQL;
  multiple tabs share one session and may show a stale transcript until reloaded.
- One turn is in flight at a time per tab. A lost response is not retried
  automatically; the draft is restored and the customer can reload history.
- The client never computes prices or totals and never parses assistant text for
  business meaning. (Milestone 2C added cart and order reads as structured API
  data; confirmation text still never drives controls.)
- A `401` requires a page reload to re-bootstrap the cookie, which the UI states.

---

## 54. ADR-048 — Customer web cart and order experience: backend-only pending state, chat confirmation, read-only order details

**Status.** Implemented in Milestone 2C (2026-12-15). The human owner approved the
plan.

**Context.** Milestone 1E exposed guest cart CRUD and pending/order-by-ID reads over
the HTTP API, and Milestone 2B delivered a text-only chat. Customers still could
not see their cart outside a rendered chat reply, could not adjust a quantity
without another chat turn, and could not tell a pending review from a confirmed
order. The existing invariants remain binding: prices and totals are backend-owned,
confirmation is an application-owned `yes`/`no` turn through the runner, and no
model-callable or client-callable confirmation path may exist.

**Decision.**

- Add a `/cart` client page that reads `GET /api/v1/cart` and renders only backend
  lines, quantities, line totals, item count, subtotal, and total. Quantity changes
  send the absolute next quantity with `PATCH /api/v1/cart/items/:menuItemId`;
  removal sends `DELETE` with no body. Every mutation replaces the rendered cart
  with the response, so the browser never derives money.
- A synchronous mutation guard plus disabled controls prevent repeated clicks. A
  failed mutation keeps the last authoritative cart visible and shows a fixed safe
  message; a `401` switches to a start-a-chat state instead of an empty cart. The
  page refreshes on window focus and tab visibility so quantities changed in chat
  appear without a reload.
- The chat reads `GET /api/v1/orders/pending` on bootstrap and after each attempted
  turn. Pending lines, totals, expiry, and status come only from that endpoint, not
  from assistant text. The panel can fill `yes` or `no` into the composer; it cannot
  send, confirm, or mutate anything itself, and changing the cart before confirming
  is explained as a stale-draft risk.
- Before a `yes`/`no` turn the hook re-reads pending state and captures the public
  `ord_` order ID. When pending resolves to `null`, it reads
  `GET /api/v1/orders/:orderId` once to show confirmed or cancelled status. That ID
  is a public order identifier, not a confirmation ID, and no `conf_` value, grant,
  or internal identifier is requested or rendered.
- A stale-draft confirmation fails through the normal `POST /api/v1/messages` error
  envelope. The chat restores the draft and shows the backend's safe message, then
  refreshes order state so the panel reports the cancelled order; the UI never
  assumes success without a backend read.
- Add a read-only `/orders/[orderId]` page over the same by-ID read. It renders the
  snapshot, status badge, and timestamps, links back to chat when confirmation is
  still possible, and has no quantity, confirmation, or mutation control. A foreign
  or missing ID behaves as not found.
- `lib/http/browser-client.ts` is the shared same-origin transport for cart and
  order calls: relative `/api` paths, `credentials: 'same-origin'`, `cache:
  'no-store'`, contract validation, fixed `401` recovery, and safe error mapping.
  Cart and order adapters live in `lib/cart/` and `lib/orders/`; both are
  browser-only. The cart keeps no browser storage, and the order panel keeps only
  in-memory view state.
- The site header, chat header, cart page, and restaurant hero link to the new
  views. Menu cards stay unchanged; items are still added through chat.

**Alternatives considered.**

- Confirming from a cart or order button: rejected. It would create a second
  confirmation path and bypass the application-owned grant, TTL, staleness check,
  and single-use rules.
- Sending the `yes`/`no` turn directly from the order panel: rejected. The customer
  must see and submit the decision in the chat with the authoritative summary, and
  tests must prove the panel cannot submit.
- Optimistically updating quantities or totals before the response: rejected.
  Prices and totals are backend-owned and an optimistic total would be browser
  arithmetic.
- Calculating a confirmed/cancelled state from the chat reply: rejected. The panel
  reads the order endpoint after pending resolves, so status is authoritative.
- Persisting cart or order state in browser storage: rejected. The cookie and
  backend session are the only identity, and stale local state would contradict
  the server.
- A separate confirmation endpoint or confirmation ID in the UI: rejected. It
  contradicts ADR-027 and ADR-043.

**Consequences.**

- A cart mutation is visible only after the backend responds; controls are disabled
  while a mutation is in flight.
- If `/orders/pending` transiently fails, the cart page keeps working and the chat
  panel keeps its last known state; the customer can refresh manually.
- Multiple tabs share the cookie and session, so a cart changed elsewhere appears
  on focus refresh, and a pending order confirmed in another tab resolves on the
  next refresh.
- Rate limiting, origin/CSRF checks, and the bounded chat queue are implemented in
  ADR-050; CORS remains intentionally disabled because the same-origin proxy is the
  only browser path.
- Payments, receipts, order history lists, and staff views remain out of scope.

---

## 55. ADR-049 — Baseline transport hardening: private API cache headers, bounded request-receive timeout, restricted link protocols, cookie-aware redaction, web response headers

**Status.** Implemented in Milestone 2D (2026-12-15). The human owner approved Pack
S1 only and explicitly deferred rate limiting, origin/CSRF enforcement, and
retention sweeps to their own milestones.

**Context.** Milestone 2D audited the security and architecture boundaries of the
shipped HTTP and web integration. The audit found no boundary violation: the HTTP
adapter delegates to services, the frontend imports only `@tablemate/contracts`,
prices and totals are backend-owned, guest identity comes from a signed cookie, and
confirmation stays inside the runner. It did find hardening gaps that are cheap and
safe to close now, and two larger gaps that belong to Milestone 1G: there is no
per-guest or per-IP rate limiting, and no explicit `Origin`/`Sec-Fetch-Site`
validation on state-changing requests.

**Decision.**

- Every `/api/*` response is sent with `Cache-Control: no-store`, `Vary: Cookie`,
  and `X-Content-Type-Options: nosniff`. Guest-scoped reads return personal data
  behind a cookie, so no intermediary may cache or replay them, and a JSON body
  must never be sniffed into another type. `/health` stays cache-neutral because it
  carries no identity.
- The Fastify listener bounds only how long a client may take to send a request
  (`requestTimeout` 120 s, with Node's `headersTimeout` still in force). Handler
  duration stays uncapped because one chat turn legitimately spans several model
  and tool steps, and a handler deadline would turn slow provider calls into
  truncated turns. Fastify's `connectionTimeout` is left at its default (disabled)
  on purpose: it is applied through `server.setTimeout`, a socket-inactivity timer
  that also fires while a slow handler is still working, so setting it truncates
  exactly the turns this milestone must protect. Idle keep-alive sockets remain
  bounded by `keepAliveTimeout`.
- The Next.js app sets `poweredByHeader: false` and sends
  `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and
  `Referrer-Policy: strict-origin-when-cross-origin` for every route. A strict
  Content-Security-Policy is deliberately excluded: it needs nonce wiring and is a
  separate approved change.
- `restaurantDataSchema.website` accepts only `http`/`https` via
  `z.url({ protocol: /^https?$/ })`. Zod's plain `z.url()` accepts `javascript:`
  and `data:` URIs; the render helper already filtered them, but the contract must
  not admit a scheme that could become an executable link.
- The logger's sensitive-key pattern includes `cookie`, so a future header dump
  cannot print the signed guest token at the default log level.
- Regression tests cover the API headers (including on a rejected request), the
  configured request timeout with no socket-inactivity timeout, the contract
  protocol restriction, the logger redaction, and the Next configuration headers
  and `poweredByHeader` flag.

**Alternatives considered.**

- Pulling Milestone 1G rate limiting and origin checks into 2D: rejected. Both need
  new configuration, a bounded queue, and a 429 contract, which is a milestone of
  its own and changes the approved sequence.
- Adding a strict CSP now: rejected. Inline styles from Tailwind and the App Router
  need nonce or hash wiring that cannot be verified in this change.
- Adding a shared/in-memory response cache: rejected. Business state is already
  in-process and cookie-scoped responses must not be cached at all.
- Deleting a session's orders and approvals on reset: rejected for this milestone.
  It changes a service interface shared by CLI and Telegram and belongs to a
  designed retention policy; the limitation is documented instead.
- Leaving `z.url()` and relying only on the render filter: rejected. Defense in
  depth at the contract boundary is cheap and testable.
- Bounding handler duration with a short `requestTimeout`: rejected. It would abort
  legitimate multi-step chat turns.

**Consequences.**

- Intermediaries cannot serve one guest's history, cart, or order to another, and
  browsers cannot sniff a JSON error into HTML.
- Long chat turns survive; only slow connections and oversized bodies are cut off.
- A restaurant profile with a non-HTTP website now fails validation at the contract
  boundary. The seed and existing fixtures already use `https://`.
- Order snapshots and resolved approval records still accumulate for the process
  lifetime, and a guest cookie still lives 30 days with no logout. Both are
  documented limitations, not fixed behavior.
- The chat API must not be exposed publicly until Milestone 1G adds per-guest and
  per-IP rate limits, a bounded queue, and explicit origin validation.

---

## 56. ADR-050 — Customer API admission control: strict origin validation, in-process rate limits, and a bounded chat queue

**Status.** Implemented in Milestone 1G (2026-12-16). Approved with two
corrections: the supplied `Origin` must be validated as a serialized origin rather
than compared only through `URL.origin`, and the queue deadline must cover the
whole wait, including the wait for an execution slot.

**Context.** Through Milestone 2D the customer API relied on `SameSite=Lax`,
JSON-only bodies, strict DTOs, a 16 KiB body limit, and per-turn `maxTurns`. Those
controls stop the simplest cross-site write and bound one turn, but they do not
stop a same-site navigation, another local origin, or a request flood. A chat turn
is expensive: one turn can call the model and several tools, so concurrent abuse
is both a cost and availability risk. TableMate must stay a single long-lived
process with in-memory business state (ADR-008, ADR-029), so shared counter
infrastructure such as Redis is neither needed nor allowed.

Browser traffic reaches the API through the Next.js `/api` rewrite. The proxy
copies request headers unchanged and only rewrites `host`, so `Origin` and
`Sec-Fetch-Site` arrive intact, but the API's socket peer is always the proxy and
any client-supplied `X-Forwarded-For` is forwarded verbatim.

**Decision.**

- **One exact origin.** `WEB_ORIGIN` is required by the HTTP entry point and holds
  one serialized origin. It must parse as an `http`/`https` URL with no
  credentials, path, query, or fragment, and is stored as `URL.origin`.
- **Strict `Origin` parsing.** A supplied `Origin` is accepted only when every
  component is an origin: scheme `http`/`https`, no credentials, empty path, no
  query, no fragment, no surrounding whitespace, and within 2 048 characters.
  `Origin: null`, malformed values, and a duplicated header (which Node joins with
  `, `) are rejected instead of being normalized. The normalized value must equal
  `WEB_ORIGIN` exactly.
- **`Origin` is authoritative, `Sec-Fetch-Site` is the fallback.** A mismatched
  `Origin` is rejected even if `Sec-Fetch-Site` looks acceptable, so rewriting one
  header cannot downgrade the check. When `Origin` is absent, `same-origin` and
  `none` are allowed; `cross-site`, `same-site`, and unrecognized values are
  rejected with `403 REQUEST_ORIGIN_REJECTED`.
- **A request with neither header is allowed.** Only a non-browser client omits
  both. Such a client carries no ambient cookie, so it is not a CSRF vector, and
  the guest identity always comes from a cookie. Failing closed instead would force
  every script, test, and future native client to synthesize `Origin` for no
  security gain.
- **Reads are not origin-checked.** `GET`/`HEAD` do not change state; the cookie's
  `SameSite=Lax` policy still governs cross-site cookie attachment.
- **Token buckets, not fixed windows.** Each bucket refills continuously at
  `capacity / windowMs`, so a client may burst up to the capacity and then sustain
  a steady rate. A fixed window lets a client spend a full allowance at the end of
  one window and again at the start of the next. Buckets are namespaced per rule,
  so one identity's chat budget never shares tokens with its read budget. Idle
  full buckets are swept at most once a minute, with no timers.
- **Per guest and per peer.** Chat turns, non-chat writes, guest-session creation,
  and reads are each metered per verified guest and per socket peer. Session
  creation gets its own peer budget because every call can insert a customer and a
  session row. Rejection is `429 RATE_LIMITED` with an integer `Retry-After`
  (the maximum wait across exceeded buckets).
- **Only the socket peer identifies a client.** `trustProxy` stays `false` and
  `X-Forwarded-For`, `X-Real-IP`, and `Forwarded` are never read; otherwise any
  client could mint a fresh budget by editing a header. IPv4-mapped peers
  (`::ffff:a.b.c.d`) are normalized so one client cannot hold two budgets.
- **Bounded chat queue.** At most 4 turns execute at once, at most 12 wait
  globally, and one session may hold one running plus one waiting turn.
  Execution slots are acquired inside the existing per-session serializer so a
  waiting turn never holds a slot its predecessor needs. Ordering is unchanged.
- **The deadline covers the whole wait.** A 20-second deadline measured from
  admission is checked before requesting a slot and again after a slot is
  granted, so an expired request never reaches the agent. A disconnected client's
  queued turn is skipped without a model call and without writing a body. A full
  session queue is `429 RATE_LIMITED`; a full global queue or an expired wait is
  `503 SERVER_BUSY`; both are retryable and carry `Retry-After`.
- **No environment knobs.** Limits and queue sizes are code constants. They are
  approved defaults for one demo process, and changing them is a reviewed code
  change rather than an operational toggle.
- **Mapped client errors log at `warn`.** A rate-limit storm must not flood the
  error log; only 5xx responses use `error`.

**Alternatives considered.**

- Rejecting every request without `Origin`: rejected. It breaks non-browser
  clients for no security gain, because CSRF requires a browser and a cookie.
- Comparing only `URL.origin`: rejected after review. `URL` normalizes away a path
  or credential, which hides a malformed header instead of rejecting it.
- A CORS middleware allowlist: rejected for this milestone. The browser never
  calls the API cross-origin, so CORS would add surface without adding a control.
- Trusting `X-Forwarded-For` with `trustProxy: true`: rejected. The Next proxy
  forwards the client's own value unchanged, so it is spoofable. Real per-client
  IP limits need a trusted proxy that overwrites the header and a reviewed
  `trustProxy` setting.
- A fixed-window counter: rejected for the boundary burst described above.
- Redis or another shared store: rejected. It contradicts the single-instance
  constraint and the no-new-infrastructure rule.
- Rejecting a turn that waits without a deadline: rejected. An unbounded queue
  lets a burst hold sockets and memory until the process fails.
- Cancelling an in-flight model call on disconnect: deferred. It would change the
  runner contract; only queued turns are skipped today.

**Consequences.**

- Cross-site state changes are rejected before any service, cookie, or model work,
  and the supplied value is never echoed to the client or written to the log.
- A burst of chat turns is shed with a retryable status instead of exhausting
  provider concurrency, and existing `yes`/`no` confirmation behavior is
  unchanged.
- Per-peer limits are effectively global ceilings for browser traffic because the
  Next proxy is the peer. Per-guest limits are the primary control. This is
  documented in `README.md` and `docs/ARCHITECTURE.md`.
- In-process counters reset on restart and are not shared across processes. A
  cookie-rotating client is bounded only by the session-creation budget, so stored
  rows can still grow slowly under sustained abuse.
- A misconfigured `WEB_ORIGIN` fails closed: real browser writes receive `403`.
  Development on a LAN address needs the matching origin.
- The CLI and Telegram interfaces are untouched; they do not import `src/http`.

---

## 57. ADR-051 — Backend-authored presentation blocks for the customer web chat

**Status.** Implemented in Customer Experience 3A (2026-12-16).

**Context.** The customer web chat could only render assistant prose. The model
could describe dishes and carts, but it could not show interactive menu cards,
dish details, or authoritative summaries without either asking the model to
produce markup or parsing free-form prose. Both would move presentation and
business facts toward the model and break the rule that the backend owns prices,
availability, cart contents, totals, and confirmation state. The terminal and
Telegram channels still need plain text, and confirmation must remain a direct
`yes`/`no` chat turn through the existing application approval workflow.

**Decision.**

- **Additive message contract.** An assistant message keeps its required plain
  `text` and may include optional validated `blocks`. Blocks are rejected on user
  messages. Existing clients and plain-text channels can ignore blocks and keep
  rendering text; no Markdown parser or HTML/JSX channel is introduced.
- **Strict bounded block types.** `packages/contracts/src/presentation.ts`
  defines discriminated-union schemas for `text`, `notice`, `food_cards`,
  `menu_collection`, `food_detail`, `suggested_replies`, `cart_summary`, and
  `order_summary`. A message carries at most 8 blocks, cards/collections at most
  12 items, and suggested replies at most 4 choices. At most one
  `suggested_replies` block is allowed and it must be the final block, so actions
  cannot hide after choices. Optional image URLs must be site-relative paths
  starting with a single `/`; leading whitespace, external hosts, protocol-relative
  URLs, backslashes, control characters, traversal segments, and non-HTTP schemes
  are rejected. The UI shows a placeholder when an image is absent or fails.
- **Backend authors blocks.** `PresentationService` builds blocks deterministically
  from validated successful tool results in the turn trace, not from model prose
  or arguments. A small `offer_reply_choices` tool lets the model request one to
  four short suggested replies; each is a label plus the exact customer message,
  and selecting one only fills and focuses the composer. There is no action or
  confirmation tool. `search_restaurant_knowledge` stays prose-only. Failed,
  max-step, and error turns emit no blocks, and one malformed tool result cannot
  break the chat reply.
- **Confirmation stays authoritative.** When a turn creates a pending order, the
  builder removes any `cart_summary` and emits one `order_summary` from the
  backend snapshot plus application-owned Confirm/Cancel choices. Those choices
  override any model-suggested replies. Approval turns produce the confirmed
  order summary or a safe notice for declined, resolved, expired, missing, or
  failed outcomes. The confirmation choices only fill `yes`/`no` into the
  composer; the customer must still send the chat turn. No confirmation
  identifier, endpoint, or auto-confirm path exists.
- **Shared public order projection.** `src/domain/order-projection.ts` defines the
  public `orderDataSchema` and `toOrderData`, used by both HTTP order routes and
  the presentation builder. Session ownership, cart fingerprint, and all
  confirmation identifiers stay server-side. Cart and order blocks carry only
  contract-validated backend DTOs.
- **Persistence aligned by message index.** Prisma `ConversationMessage` gains a
  nullable `presentation` JSONB column (`20261216000000_add_message_presentation`).
  The session store accepts optional presentations aligned with the appended or
  replaced messages and rejects non-assistant presentations or length mismatches.
  History projection returns valid stored blocks on assistant messages and
  degrades malformed or stale stored blocks to text-only entries. Existing rows
  remain text-only.
- **Web rendering only.** `apps/customer-web` renders validated blocks as React
  text with the existing design tokens: responsive food-card grids, an accessible
  dish detail dialog/panel, notices, inline cart/order summaries, and suggested
  reply buttons. Add-to-cart calls the existing `POST /api/v1/cart/items` through
  a guarded hook and shows backend-confirmed feedback; it never mutates local
  totals. Suggested replies never auto-send or confirm. The browser keeps no
  storage, confirmation ID, or price arithmetic.

**Alternatives considered.**

- Letting the model emit HTML, JSX, Markdown, or arbitrary JSON blocks: rejected.
  It invites injection, untrusted layouts, and model-invented prices or
  confirmation state; output could not be trusted even with sanitization.
- Parsing tool calls or prose in the browser to infer cards: rejected. The browser
  would duplicate backend semantics and become coupled to model wording or
  internals, and could drift from the authoritative contracts.
- Requiring blocks on every assistant message: rejected. Plain prose replies and
  existing persisted histories remain valid, and Telegram/CLI stay text-only.
- A separate confirmation button or endpoint: rejected. It contradicts ADR-027,
  ADR-043, and the invariant that confirmation is a direct customer response
  through the application state machine.
- Storing blocks in a new table or rewriting existing messages: rejected. A
  nullable column aligned with the message sequence is the smallest migration and
  keeps old history intact.
- Rejecting an entire history read when one stored block is malformed: rejected.
  Degrading that message to its text keeps history readable and avoids turning
  old/corrupt data into a persistent outage.

**Consequences.**

- The web chat can present rich, interactive dish and order UI while the model
  remains prose-only and every price, availability flag, cart line, total, and
  order status still comes from validated backend results.
- Telegram and the terminal ignore `blocks` and keep their existing text
  behavior; CLI and Telegram tests assert no block-driven behavior leaks in.
- Assistant message JSON grows by the presentation payload, bounded by the
  contract limits. Stored blocks can become stale relative to later cart or
  profile changes, so summaries describe the turn in which they were authored;
  live cart and order pages remain the source of truth for current state.
- Images are optional site-relative paths; the product ships no image assets or
  upload pipeline yet, so cards without a valid image show a placeholder.
- A malformed stored presentation fails closed to text-only rather than causing a
  history error. The model still cannot emit blocks directly; only the backend
  builder can.
